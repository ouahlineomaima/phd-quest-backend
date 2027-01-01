import { Injectable, NotFoundException, ConflictException, HttpException } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection, Types } from 'mongoose';
import type { ClientSession, mongo } from 'mongoose';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { AuthClock, AuthSettings } from '../../../../auth/auth-settings';
import { SessionService } from '../../../auth/business/services/session.service';
import { WorkspacesService } from '../../../workspaces/business/services/workspaces.service';
import { WorkspacesRepository } from '../../../workspaces/persistence/repositories/workspaces.repository';
import type { AuthenticatedIdentity } from '../../../auth/api/contracts/auth-context';
import type {
  SocialProfile,
  Friendship,
  Competition,
  CompetitionMember,
  SocialNotification,
  NotificationJob,
  SocialEvidence,
} from '../interfaces/social.interface';
import type { UserRecord } from '../../../users/persistence/interfaces/user.interface';
import { UserStatus } from '../../../users/persistence/enums/user-status.enum';
import { fenceCompetitions } from '../../business/services/social-evidence';
export const socialKey = (...parts: string[]) =>
  createHash('sha256').update(parts.join(':')).digest('hex');
export const literalSearch = (value = '') => value.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function pageInfo(page: number, pageSize: number, total: number) {
  return {
    page,
    pageSize,
    total,
    totalPages: Math.ceil(total / pageSize),
    hasPrevious: page > 1,
    hasNext: page * pageSize < total,
  };
}
interface Collections {
  social_profiles: SocialProfile;
  friendships: Friendship;
  competitions: Competition;
  competition_members: CompetitionMember;
  notifications: SocialNotification;
  notification_outbox: NotificationJob;
  social_activity_evidence: SocialEvidence;
}
@Injectable()
export class SocialRepository {
  constructor(
    @InjectConnection() readonly connection: Connection,
    readonly clock: AuthClock,
    private readonly sessions: SessionService,
    private readonly workspaces: WorkspacesService,
    private readonly settings: AuthSettings,
    private readonly memberships: WorkspacesRepository,
  ) {}
  get notificationDelivery() {
    return this.settings.value.notifications;
  }
  collection<K extends keyof Collections>(name: K) {
    return this.connection.collection<Collections[K]>(name);
  }
  async read<T>(work: (session: ClientSession) => Promise<T>) {
    return this.connection.transaction(work, {
      readConcern: { level: 'snapshot' },
      writeConcern: { w: 'majority' },
    });
  }
  async write<T>(identity: AuthenticatedIdentity, work: (session: ClientSession) => Promise<T>) {
    return this.read(async (session) => {
      await this.sessions.validateInside(identity, session);
      const context = await this.workspaces.resolve(identity, session);
      if (
        !(await this.memberships.fenceAuthorization(context.workspaceId, context.userId, session))
          .modifiedCount
      )
        throw new NotFoundException('Workspace unavailable.');
      await this.profile(identity.userId, session);
      await this.collection('social_profiles').updateOne(
        { _id: identity.userId },
        { $inc: { fence: 1 } },
        { session },
      );
      return work(session);
    });
  }
  async profile(userId: string, session: ClientSession) {
    const profiles = this.collection('social_profiles');
    let row = await profiles.findOne({ _id: userId }, { session });
    if (!row) {
      row = {
        _id: userId,
        friendCode: randomBytes(12).toString('hex').toUpperCase(),
        fence: 0,
        createdAt: this.clock.now(),
      };
      await profiles.insertOne(row, { session });
    }
    return row;
  }
  async user(userId: string, session: ClientSession) {
    if (!/^[a-f0-9]{24}$/.test(userId)) throw new NotFoundException();
    const row = await this.connection.collection<UserRecord>('auth_users').findOne(
      {
        _id: new Types.ObjectId(userId),
        status: UserStatus.Active,
        emailVerifiedAt: { $type: 'date' },
      },
      { session },
    );
    if (!row) throw new NotFoundException('Researcher unavailable.');
    return row;
  }
  async workspace(userId: string, session: ClientSession) {
    await this.user(userId, session);
    const row = await this.connection
      .collection('workspaces')
      .findOne({ createdBy: new Types.ObjectId(userId), type: 'PERSONAL' }, { session });
    if (
      !row ||
      !(await this.connection.collection('workspace_memberships').findOne(
        {
          workspaceId: row._id,
          userId: new Types.ObjectId(userId),
          status: 'ACTIVE',
          role: 'OWNER',
        },
        { session },
      ))
    )
      throw new NotFoundException('Researcher workspace unavailable.');
    return row._id.toString();
  }
  async pair(a: string, b: string, session: ClientSession) {
    return this.collection('friendships').findOne(
      { _id: socialKey(...[a, b].sort()) },
      { session },
    );
  }
  async requireFriend(a: string, b: string, session: ClientSession) {
    const row = await this.pair(a, b, session);
    if (!row || row.status !== 'accepted') throw new NotFoundException('Researcher unavailable.');
    return row;
  }
  async rate(userId: string, action: string, maximum: number) {
    const now = this.clock.now(),
      start = new Date(Math.floor(now.getTime() / 3600000) * 3600000);
    const bucketKey = createHmac('sha256', this.settings.value.rateKey)
      .update('social:' + action + ':' + userId)
      .digest('hex');
    const row = await this.connection
      .collection('auth_rate_limits')
      .findOneAndUpdate(
        { bucketKey, windowStart: start },
        { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date(start.getTime() + 7200000) } },
        { upsert: true, returnDocument: 'after' },
      );
    if ((row?.count as number) > maximum)
      throw new HttpException(
        {
          code: 'SOCIAL_RATE_LIMITED',
          message: 'Too many social requests. Try again later.',
          details: {
            retryAfterSeconds: Math.ceil((start.getTime() + 3600000 - now.getTime()) / 1000),
            rateLimitScope: 'social_' + action.replaceAll('-', '_'),
            limitedBy: 'account',
          },
        },
        429,
      );
  }
  async fenceParticipants(competitionId: string, session: ClientSession) {
    await this.collection('competitions').updateOne(
      { _id: competitionId },
      { $inc: { fence: 1 } },
      { session },
    );
  }
  async researchFence(userId: string, workspaceId: string, session: ClientSession) {
    await fenceCompetitions(this.connection, { userId, workspaceId }, session);
  }
  conflict(message: string): never {
    throw new ConflictException(message);
  }
  async page<K extends keyof Collections>(
    name: K,
    filter: mongo.Filter<Collections[K]>,
    page: number,
    size: number,
    session: ClientSession,
  ) {
    const collection = this.collection(name);
    const total = await collection.countDocuments(filter, { session });
    const items = await collection
      .find(filter, { session })
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * size)
      .limit(size)
      .toArray();
    return { items, pagination: pageInfo(page, size, total) };
  }
}
