import { Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { ClientSession } from 'mongoose';
import { Types } from 'mongoose';
import {
  SocialRepository,
  socialKey,
} from '../../../social/persistence/repositories/social.repository';
import type { NotificationType } from '../../../social/persistence/enums/social.enums';
import type { AuthenticatedIdentity } from '../../../auth/api/contracts/auth-context';
import type { NotificationQuery } from '../../../social/api/dtos/social.dto';
import { socialObjective } from '../../../email/business/services/social-email';
import type { SocialNotification } from '../../../social/persistence/interfaces/social.interface';
@Injectable()
export class NotificationsService {
  constructor(private readonly repo: SocialRepository) {}
  async emit(
    session: ClientSession,
    recipient: string,
    actor: string,
    type: NotificationType,
    reference: string,
    version: number,
    title: string,
    email = false,
  ) {
    const id = socialKey(recipient, type, reference, String(version));
    const at = this.repo.clock.now();
    const actorRow = /^[a-f0-9]{24}$/.test(actor)
      ? await this.repo.connection
          .collection('auth_users')
          .findOne({ _id: new Types.ObjectId(actor) }, { session, projection: { displayName: 1 } })
      : null;
    const name = String(actorRow?.displayName ?? 'A researcher');
    let description = '';
    let victory: SocialNotification['victory'];
    if (type.startsWith('friend-')) {
      const messages: Partial<Record<NotificationType, string>> = {
        'friend-request': ' sent you a friend request.',
        'friend-accepted': ' accepted your friend request.',
        'friend-declined': ' declined your friend request.',
        'friend-cancelled': ' cancelled their friend request.',
      };
      title = name + (messages[type] ?? ' updated a friend request.');
    } else {
      const competition = await this.repo
        .collection('competitions')
        .findOne({ _id: reference }, { session });
      if (competition) {
        description = socialObjective(competition);
        title =
          type === 'competition-invitation'
            ? name + ' invited you to ' + competition.title + '.'
            : type === 'competition-started'
              ? competition.title + ' has started.'
              : competition.state === 'cancelled'
                ? competition.title + ' was cancelled.'
                : competition.winners.includes(recipient)
                  ? 'You ' +
                    (competition.winners.length > 1 ? 'shared victory in ' : 'won ') +
                    competition.title +
                    '.'
                  : competition.title + ' has finished.';
        if (
          type === 'competition-completed' &&
          competition.state === 'completed' &&
          competition.type === 'race' &&
          competition.winners.includes(recipient) &&
          competition.target !== null
        )
          victory = {
            competitionName: competition.title,
            metric: competition.metric,
            target: competition.target,
            shared: competition.winners.length > 1,
            achievedAt: competition.completedAt!,
          };
      }
    }
    const result = await this.repo.collection('notifications').updateOne(
      { _id: id },
      {
        $setOnInsert: {
          _id: id,
          recipient,
          actor,
          type,
          reference,
          version,
          title,
          ...(description ? { description } : {}),
          ...(victory ? { victory } : {}),
          createdAt: at,
          readAt: null,
        },
      },
      { session, upsert: true },
    );
    if (email && result.upsertedCount)
      await this.repo.collection('notification_outbox').insertOne(
        {
          _id: randomUUID(),
          notificationId: id,
          state: 'pending',
          attempts: 0,
          nextAttemptAt: at,
          leaseUntil: null,
          leaseToken: null,
          createdAt: at,
          deliveredAt: null,
        },
        { session },
      );
  }
  async list(identity: AuthenticatedIdentity, query: NotificationQuery) {
    return this.repo.read(async (session) => {
      const rows = await this.repo.page(
        'notifications',
        { recipient: identity.userId, ...(query.status === 'unread' ? { readAt: null } : {}) },
        query.page,
        query.pageSize,
        session,
      );
      return {
        ...rows,
        items: rows.items.map(
          ({ recipient: _recipient, celebratedAt: _celebratedAt, ...row }) => row,
        ),
        unread: await this.repo
          .collection('notifications')
          .countDocuments({ recipient: identity.userId, readAt: null }, { session }),
        pollAfterSeconds: 30,
        ...(query.victorySince
          ? { victoryPending: await this.pendingVictory(identity, query.victorySince, session) }
          : {}),
      };
    });
  }
  async unread(identity: AuthenticatedIdentity) {
    return {
      unread: await this.repo
        .collection('notifications')
        .countDocuments({ recipient: identity.userId, readAt: null }),
      pollAfterSeconds: 30,
    };
  }
  celebrationBoundary() {
    return { since: this.repo.clock.now().toISOString() };
  }
  private victoryFilter(identity: AuthenticatedIdentity, since: string) {
    return {
      recipient: identity.userId,
      type: 'competition-completed' as const,
      createdAt: { $gte: new Date(since) },
      victory: { $exists: true },
      'victory.achievedAt': { $gte: new Date(since) },
      celebratedAt: { $exists: false },
    };
  }
  private async pendingVictory(
    identity: AuthenticatedIdentity,
    since: string,
    session: ClientSession,
  ) {
    if (
      await this.repo
        .collection('notifications')
        .findOne(this.victoryFilter(identity, since), { session, projection: { _id: 1 } })
    )
      return true;
    // Preserve the existing early target-settlement path; the worker remains authoritative too.
    return !!(await this.repo.collection('competition_members').findOne(
      {
        userId: identity.userId,
        status: 'accepted',
        final: { $exists: false },
        targetAchievedAt: { $type: 'date' },
      },
      { session, projection: { _id: 1 } },
    ));
  }
  async claimVictories(identity: AuthenticatedIdentity, since: string) {
    const filter = this.victoryFilter(identity, since);
    // Old clients may still issue empty claims. Do not enter write fences for an empty read.
    if (!(await this.repo.collection('notifications').findOne(filter, { projection: { _id: 1 } })))
      return { items: [] };
    return this.repo.write(identity, async (session) => {
      const rows = await this.repo
        .collection('notifications')
        .find(filter, { session })
        .sort({ createdAt: 1, _id: 1 })
        .limit(20)
        .toArray();
      if (rows.length)
        await this.repo.collection('notifications').updateMany(
          {
            _id: { $in: rows.map((r) => r._id) },
            recipient: identity.userId,
            celebratedAt: { $exists: false },
          },
          { $set: { celebratedAt: this.repo.clock.now() } },
          { session },
        );
      return { items: rows.map((r) => ({ id: r._id, competitionId: r.reference, ...r.victory! })) };
    });
  }
  read(identity: AuthenticatedIdentity, id: string, state: 'read' | 'unread') {
    return this.repo.write(identity, async (session) => {
      const result = await this.repo
        .collection('notifications')
        .updateOne(
          { _id: id, recipient: identity.userId },
          { $set: { readAt: state === 'read' ? this.repo.clock.now() : null } },
          { session },
        );
      if (!result.matchedCount) throw new NotFoundException();
      return { saved: true };
    });
  }
  readAll(identity: AuthenticatedIdentity) {
    return this.repo.write(identity, async (session) => {
      await this.repo
        .collection('notifications')
        .updateMany(
          { recipient: identity.userId, readAt: null },
          { $set: { readAt: this.repo.clock.now() } },
          { session },
        );
      return { saved: true };
    });
  }
  async owned(identity: AuthenticatedIdentity, id: string) {
    const row = await this.repo
      .collection('notifications')
      .findOne({ _id: id, recipient: identity.userId });
    if (!row) throw new NotFoundException();
    return row;
  }
  async context(identity: AuthenticatedIdentity, id: string) {
    const row = await this.owned(identity, id);
    let actions: string[] = [];
    if (
      row.type === 'friend-request' &&
      (await this.repo.collection('friendships').findOne({
        _id: row.reference,
        recipient: identity.userId,
        status: 'pending',
        version: row.version,
      }))
    )
      actions = ['accept', 'decline'];
    if (
      row.type === 'competition-invitation' &&
      (await this.repo.collection('competitions').findOne({
        _id: row.reference,
        state: 'scheduled',
        version: row.version,
        startsAt: { $gt: this.repo.clock.now() },
      })) &&
      (await this.repo.collection('competition_members').findOne({
        competitionId: row.reference,
        userId: identity.userId,
        status: 'invited',
        version: row.version,
      }))
    )
      actions = ['accept', 'decline'];
    return {
      id,
      version: row.version,
      actions,
      route: row.type.startsWith('friend-')
        ? '/app/friends'
        : '/app/competitions?competition=' + encodeURIComponent(row.reference),
    };
  }
}
