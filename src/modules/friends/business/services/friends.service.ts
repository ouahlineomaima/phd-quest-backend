import {
  Injectable,
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import type { ClientSession } from 'mongoose';
import {
  SocialRepository,
  socialKey,
  literalSearch,
  pageInfo,
} from '../../../social/persistence/repositories/social.repository';
import { NotificationsService } from '../../../notifications/business/services/notifications.service';
import type { AuthenticatedIdentity } from '../../../auth/api/contracts/auth-context';
import type { DiscoveryDto, FriendsQuery } from '../../../social/api/dtos/social.dto';
import type { UserRecord } from '../../../users/persistence/interfaces/user.interface';
import { UserStatus } from '../../../users/persistence/enums/user-status.enum';
@Injectable()
export class FriendsService {
  constructor(
    private readonly repo: SocialRepository,
    private readonly notifications: NotificationsService,
  ) {}
  async initialize(identity: AuthenticatedIdentity) {
    return this.repo.write(identity, async (session) => ({
      friendCode: (await this.repo.profile(identity.userId, session)).friendCode,
    }));
  }
  async summary(identity: AuthenticatedIdentity) {
    const [counts] = await this.repo
      .collection('friendships')
      .aggregate<{ friends: number; incoming: number; outgoing: number }>([
        { $match: { users: identity.userId } },
        {
          $group: {
            _id: null,
            friends: { $sum: { $cond: [{ $eq: ['$status', 'accepted'] }, 1, 0] } },
            incoming: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $eq: ['$status', 'pending'] },
                      { $eq: ['$recipient', identity.userId] },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
            outgoing: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $eq: ['$status', 'pending'] },
                      { $eq: ['$requester', identity.userId] },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
          },
        },
        { $project: { _id: 0, friends: 1, incoming: 1, outgoing: 1 } },
      ])
      .toArray();
    return counts ?? { friends: 0, incoming: 0, outgoing: 0 };
  }
  private async recipient(input: DiscoveryDto, session: ClientSession) {
    const id =
      input.by === 'code'
        ? (
            await this.repo
              .collection('social_profiles')
              .findOne({ friendCode: input.value.trim().toUpperCase() }, { session })
          )?._id
        : null;
    const match =
      input.by === 'email'
        ? { emailNormalized: input.value.trim().toLowerCase() }
        : id && /^[a-f0-9]{24}$/.test(id)
          ? { _id: new Types.ObjectId(id) }
          : null;
    if (!match)
      throw new BadRequestException({
        code: 'RECIPIENT_UNAVAILABLE',
        message: 'No eligible recipient is available for this request.',
      });
    const user = await this.repo.connection
      .collection<UserRecord>('auth_users')
      .findOne(
        { ...match, status: UserStatus.Active, emailVerifiedAt: { $type: 'date' } },
        { session },
      );
    if (!user)
      throw new BadRequestException({
        code: 'RECIPIENT_UNAVAILABLE',
        message: 'No eligible recipient is available for this request.',
      });
    try {
      await this.repo.workspace(user._id.toString(), session);
    } catch {
      throw new BadRequestException({
        code: 'RECIPIENT_UNAVAILABLE',
        message: 'No eligible recipient is available for this request.',
      });
    }
    return user;
  }
  async discover(identity: AuthenticatedIdentity, input: DiscoveryDto) {
    await this.repo.rate(identity.userId, 'discovery', 15);
    return this.repo.read(async (session) => {
      const user = await this.recipient(input, session);
      if (user._id.toString() === identity.userId)
        throw new BadRequestException('You cannot invite yourself.');
      return { eligible: true };
    });
  }
  async request(identity: AuthenticatedIdentity, input: DiscoveryDto) {
    await this.repo.rate(identity.userId, 'request', 20);
    return this.repo.write(identity, async (session) => {
      const recipient = (await this.recipient(input, session))._id.toString();
      if (recipient === identity.userId)
        throw new BadRequestException('You cannot invite yourself.');
      await this.repo.profile(recipient, session);
      await this.repo
        .collection('social_profiles')
        .updateOne({ _id: recipient }, { $inc: { fence: 1 } }, { session });
      const pair = await this.repo.pair(identity.userId, recipient, session),
        now = this.repo.clock.now();
      if (pair?.status === 'accepted') throw new ConflictException('You are already friends.');
      if (pair?.status === 'pending')
        throw new ConflictException(
          'A request already exists between these accounts. Accept or decline the incoming request explicitly.',
        );
      if (pair?.cooldownUntil && pair.cooldownUntil > now)
        throw new ConflictException(
          'Wait seven days after a declined request before sending another.',
        );
      if (
        (await this.repo
          .collection('friendships')
          .countDocuments({ users: recipient, status: 'pending' }, { session })) >= 50 ||
        (await this.repo
          .collection('friendships')
          .countDocuments({ users: identity.userId, status: 'pending' }, { session })) >= 50
      )
        throw new ConflictException(
          'Too many pending friend requests. Resolve existing requests first.',
        );
      const row = {
        _id: socialKey(...[identity.userId, recipient].sort()),
        users: [identity.userId, recipient].sort(),
        requester: identity.userId,
        recipient,
        status: 'pending' as const,
        version: (pair?.version ?? 0) + 1,
        createdAt: pair?.createdAt ?? now,
        updatedAt: now,
        cooldownUntil: pair?.cooldownUntil ?? null,
        acceptedAt: null,
      };
      await this.repo
        .collection('friendships')
        .replaceOne({ _id: row._id }, row, { session, upsert: true });
      await this.notifications.emit(
        session,
        recipient,
        identity.userId,
        'friend-request',
        row._id,
        row.version,
        'Friend request received',
        true,
      );
      return { id: row._id, status: row.status, version: row.version };
    });
  }
  action(
    identity: AuthenticatedIdentity,
    id: string,
    action: 'accept' | 'decline' | 'cancel' | 'remove',
    version: number,
  ) {
    return this.repo.write(identity, async (session) => {
      const row = await this.repo
        .collection('friendships')
        .findOne({ _id: id, users: identity.userId }, { session });
      if (!row) throw new NotFoundException();
      if (row.version !== version)
        throw new ConflictException('This friend request changed. Refresh before acting.');
      if (action === 'remove') {
        if (row.status !== 'accepted')
          throw new ConflictException('Only accepted friends can be removed.');
      } else {
        if (row.status !== 'pending')
          throw new ConflictException('This friend request is no longer pending.');
        if (
          action === 'cancel'
            ? row.requester !== identity.userId
            : row.recipient !== identity.userId
        )
          throw new NotFoundException();
      }
      const other = row.users.find((user) => user !== identity.userId)!;
      if (action === 'accept') await this.repo.user(other, session);
      await this.repo
        .collection('social_profiles')
        .updateOne({ _id: other }, { $inc: { fence: 1 } }, { session });
      if (
        action === 'accept' &&
        ((await this.repo
          .collection('friendships')
          .countDocuments({ users: identity.userId, status: 'accepted' }, { session })) >= 500 ||
          (await this.repo
            .collection('friendships')
            .countDocuments({ users: other, status: 'accepted' }, { session })) >= 500)
      )
        throw new ConflictException('The supported friend-list limit is 500.');
      const now = this.repo.clock.now(),
        status =
          action === 'accept'
            ? 'accepted'
            : action === 'decline'
              ? 'declined'
              : action === 'cancel'
                ? 'cancelled'
                : 'removed';
      await this.repo.collection('friendships').updateOne(
        { _id: id },
        {
          $set: {
            status,
            updatedAt: now,
            ...(action === 'accept' ? { acceptedAt: now } : {}),
            ...(action === 'decline'
              ? { cooldownUntil: new Date(now.getTime() + 7 * 86400000) }
              : {}),
          },
        },
        { session },
      );
      if (action === 'accept' || action === 'decline' || action === 'cancel')
        await this.notifications.emit(
          session,
          action === 'cancel' ? row.recipient : row.requester,
          identity.userId,
          action === 'accept'
            ? 'friend-accepted'
            : action === 'cancel'
              ? 'friend-cancelled'
              : 'friend-declined',
          id,
          version,
          action === 'accept'
            ? 'Friend request accepted'
            : action === 'cancel'
              ? 'Friend request cancelled'
              : 'Friend request declined',
        );
      return { id, status, version };
    });
  }
  list(identity: AuthenticatedIdentity, query: FriendsQuery) {
    return this.repo.read(async (session) => {
      const filter =
        query.list === 'friends'
          ? { users: identity.userId, status: 'accepted' }
          : query.list === 'incoming'
            ? { recipient: identity.userId, status: 'pending' }
            : { requester: identity.userId, status: 'pending' };
      const [result] = await this.repo
        .collection('friendships')
        .aggregate<{ items: Record<string, unknown>[]; count: { total: number }[] }>(
          [
            { $match: filter },
            {
              $set: {
                other: {
                  $first: {
                    $filter: {
                      input: '$users',
                      as: 'user',
                      cond: { $ne: ['$$user', identity.userId] },
                    },
                  },
                },
              },
            },
            {
              $lookup: {
                from: 'auth_users',
                let: { other: '$other' },
                pipeline: [
                  {
                    $match: {
                      $expr: { $eq: [{ $toString: '$_id' }, '$$other'] },
                      status: 'active',
                      emailVerifiedAt: { $type: 'date' },
                    },
                  },
                  { $project: { _id: 0, displayName: 1 } },
                ],
                as: 'profile',
              },
            },
            { $unwind: '$profile' },
            ...(query.search
              ? [
                  {
                    $match: {
                      'profile.displayName': { $regex: literalSearch(query.search), $options: 'i' },
                    },
                  },
                ]
              : []),
            { $sort: { updatedAt: -1, _id: -1 } },
            {
              $facet: {
                count: [{ $count: 'total' }],
                items: [
                  { $skip: (query.page - 1) * query.pageSize },
                  { $limit: query.pageSize },
                  {
                    $project: {
                      _id: 0,
                      id: '$_id',
                      userId: '$other',
                      displayName: '$profile.displayName',
                      status: 1,
                      version: 1,
                      createdAt: 1,
                      updatedAt: 1,
                      acceptedAt: 1,
                    },
                  },
                ],
              },
            },
          ],
          { session },
        )
        .toArray();
      return {
        items: result?.items ?? [],
        pagination: pageInfo(query.page, query.pageSize, result?.count[0]?.total ?? 0),
      };
    });
  }
}
