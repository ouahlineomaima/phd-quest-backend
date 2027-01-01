import { Injectable, NotFoundException } from '@nestjs/common';
import type { RewardAccount } from '../../../challenges/business/services/reward-accounting';
import { AuthSettings } from '../../../../auth/auth-settings';
import { randomUUID } from 'node:crypto';
import type { ClientSession, mongo } from 'mongoose';
import { Types } from 'mongoose';
import {
  defaultPreferences,
  noticeKey,
  quiet,
  reminderChannels,
  reminderQuiet,
  defaultCelebrations,
  defaultReminderSound,
} from './notification-policy';
import type {
  NoticePreferences,
  NotificationTransition,
  ReminderJob,
} from '../../persistence/interfaces/notification.interface';
import {
  NOTICE_CATEGORIES,
  REMINDER_KINDS,
} from '../../persistence/interfaces/notification.interface';
import { researchNoticeState } from './research-notifications';
import { RemindersService } from './reminders.service';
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
  constructor(
    private readonly repo: SocialRepository,
    private readonly reminders: RemindersService,
    private readonly settings: AuthSettings,
  ) {}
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
        const member = competition.rewardPolicy
          ? await this.repo
              .collection('competition_members')
              .findOne({ competitionId: reference, userId: recipient }, { session })
          : null;
        const isWinner = member?.final?.winner ?? competition.winners.includes(recipient);
        description = socialObjective(competition);
        title =
          type === 'competition-invitation'
            ? name + ' invited you to ' + competition.title + '.'
            : type === 'competition-started'
              ? competition.title + ' has started.'
              : competition.state === 'cancelled'
                ? competition.title + ' was cancelled.'
                : isWinner
                  ? 'You ' +
                    (competition.winners.length > 1 ? 'shared victory in ' : 'won ') +
                    competition.title +
                    '.'
                  : competition.title + ' has finished.';
        if (
          type === 'competition-completed' &&
          competition.state === 'completed' &&
          competition.type === 'race' &&
          isWinner &&
          competition.target !== null
        )
          victory = {
            competitionName: competition.title,
            metric: competition.metric,
            target: competition.target,
            shared: competition.winners.length > 1,
            achievedAt: competition.completedAt!,
          };
        if (
          type === 'competition-completed' &&
          competition.state === 'completed' &&
          member?.rewardResult &&
          (member.rewardResult.freezesEarned > 0 || (competition.type === 'race' && isWinner))
        )
          victory = {
            competitionName: competition.title,
            metric: competition.metric,
            target: competition.target ?? member.final?.score ?? 0,
            shared: (competition.winnerCount ?? competition.winners.length) > 1,
            achievedAt: competition.completedAt!,
            freezesEarned: member.rewardResult.freezesEarned,
            rank: member.final?.rank ?? undefined,
            winner: isWinner,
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
    // Optional delivery preferences must not make a social transition depend on an active recipient.
    const workspace = await this.repo.connection
      .collection('workspaces')
      .findOne(
        { createdBy: new Types.ObjectId(recipient), type: 'PERSONAL' },
        { session, projection: { _id: 1 } },
      );
    const workspaceId = workspace ? String(workspace._id) : '';
    const prefs =
      (await this.repo.connection
        .collection<NoticePreferences>('notification_preferences')
        .findOne({ _id: noticeKey(recipient, workspaceId) }, { session })) ??
      defaultPreferences(recipient, workspaceId);
    if (
      (email || type !== 'friend-request') &&
      this.settings.value.notifications.emailEnabled &&
      prefs.categories.social.email &&
      result.upsertedCount
    )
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
    if (
      result.upsertedCount &&
      prefs.categories.social.push &&
      this.settings.value.notifications.pushEnabled
    )
      await this.repo.collection('notification_outbox').insertOne(
        {
          _id: noticeKey(id, 'push'),
          notificationId: id,
          channel: 'push',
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
  private origin(identity: AuthenticatedIdentity) {
    return {
      $or: [
        { originTab: { $exists: false } },
        { originTab: identity.presentationTab ?? '', originSession: identity.sessionId },
      ],
    };
  }
  async list(identity: AuthenticatedIdentity, query: NotificationQuery) {
    return this.repo.read(async (session) => {
      const workspaceId = await this.repo.workspace(identity.userId, session);
      const prefs =
        (await this.repo.connection
          .collection<NoticePreferences>('notification_preferences')
          .findOne({ _id: noticeKey(identity.userId, workspaceId) }, { session })) ??
        defaultPreferences(identity.userId, workspaceId);
      const categories = NOTICE_CATEGORIES.filter(
        (category) =>
          prefs.categories[category].inApp &&
          (query.category === 'all' || query.category === undefined || category === query.category),
      );
      const audience: mongo.Filter<SocialNotification> = {
        $and: [
          { recipient: identity.userId },
          { inAppVisible: { $ne: false } },
          { $or: [{ workspaceId: { $exists: false } }, { workspaceId }] },
          {
            $or: [
              { category: { $in: categories } },
              ...(categories.includes('social') ? [{ category: { $exists: false } }] : []),
            ],
          },
        ],
      };
      const rows = await this.repo.page(
        'notifications',
        { ...audience, ...(query.status === 'unread' ? { readAt: null } : {}) },
        query.page,
        query.pageSize,
        session,
      );
      const presentationCategories = NOTICE_CATEGORIES.filter(
        (c) =>
          prefs.categories[c].inApp ||
          (prefs.categories[c].desktop &&
            (c === 'reminders' || !quiet(this.repo.clock.now(), identity.user.timezone, prefs))),
      );
      const reminderPresentationKinds = REMINDER_KINDS.filter((kind) => {
        const channels = reminderChannels(prefs, kind, identity.user.timezone);
        return (
          channels.inApp ||
          (channels.desktop && !reminderQuiet(this.repo.clock.now(), prefs, identity.user.timezone))
        );
      });
      const presentationIds = query.victorySince
        ? (
            await this.repo
              .collection('notifications')
              .find(
                {
                  recipient: identity.userId,
                  presentedAt: { $exists: false },
                  obsoleteAt: { $exists: false },
                  createdAt: { $gte: new Date(query.victorySince) },
                  $and: [
                    {
                      $or: [
                        { type: { $ne: 'research-reminder' } },
                        { reminderKind: { $in: reminderPresentationKinds } },
                        { reminderKind: { $exists: false } },
                      ],
                    },
                    this.origin(identity),
                    { $or: [{ workspaceId }, { workspaceId: { $exists: false } }] },
                    {
                      $or: [
                        { category: { $in: presentationCategories } },
                        ...(presentationCategories.includes('social')
                          ? [{ category: { $exists: false } }]
                          : []),
                      ],
                    },
                  ],
                  $nor: [{ type: 'competition-completed', victory: { $exists: true } }],
                },
                { session, projection: { _id: 1, originTab: 1 } },
              )
              .sort({ createdAt: 1, _id: 1 })
              .limit(20)
              .toArray()
          ).map((n) => ({
            id: n._id,
            own: n.originTab === identity.presentationTab && !!n.originTab,
          }))
        : [];
      return {
        ...rows,
        accountingVersion:
          (
            await this.repo.connection
              .collection<RewardAccount>('personal_challenge_credits')
              .findOne(
                {
                  workspaceId,
                  userId: identity.userId,
                  challengeId: 'inventory',
                  sourceId: 'streak_freeze',
                },
                { session, projection: { version: 1 } },
              )
          )?.version ?? 0,
        presentationIds: presentationIds.filter((n) => !n.own).map((n) => n.id),
        ownPresentationIds: presentationIds.filter((n) => n.own).map((n) => n.id),
        experience: {
          celebrations: prefs.celebrations ?? defaultCelebrations(),
          reminderSound: prefs.reminderSound ?? defaultReminderSound(),
          desktopDetails: prefs.desktopDetails ?? false,
        },
        items: rows.items.map(
          ({
            recipient: _recipient,
            workspaceId: _workspaceId,
            sourceKey: _sourceKey,
            originTab: _originTab,
            originSession: _originSession,
            celebratedAt: _celebratedAt,
            ...row
          }) => row,
        ),
        unread: await this.repo
          .collection('notifications')
          .countDocuments({ ...audience, readAt: null }, { session }),
        pollAfterSeconds: 30,
        ...(query.victorySince
          ? {
              victoryPending:
                presentationCategories.includes('social') &&
                (await this.pendingVictory(identity, query.victorySince, session)),
            }
          : {}),
      };
    });
  }
  async unread(identity: AuthenticatedIdentity) {
    const result = await this.list(identity, {
      page: 1,
      pageSize: 1,
      status: 'all',
      category: 'all',
    });
    return { unread: result.unread, pollAfterSeconds: 30 };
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
      const workspaceId = await this.repo.workspace(identity.userId, session);
      const prefs =
        (await this.repo.connection
          .collection<NoticePreferences>('notification_preferences')
          .findOne({ _id: noticeKey(identity.userId, workspaceId) }, { session })) ??
        defaultPreferences(identity.userId, workspaceId);
      const channels = prefs.categories.social;
      const desktop =
        channels.desktop && !quiet(this.repo.clock.now(), identity.user.timezone, prefs);
      if (!channels.inApp && !desktop) return { items: [] };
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
      return {
        items: rows.map((r) => ({
          id: r._id,
          competitionId: r.reference,
          ...r.victory!,
          toast: channels.inApp,
          desktop,
        })),
      };
    });
  }
  read(identity: AuthenticatedIdentity, id: string, state: 'read' | 'unread') {
    return this.repo.write(identity, async (session) => {
      const workspaceId = await this.repo.workspace(identity.userId, session);
      const result = await this.repo.collection('notifications').updateOne(
        {
          _id: id,
          recipient: identity.userId,
          $or: [{ workspaceId }, { workspaceId: { $exists: false } }],
        },
        { $set: { readAt: state === 'read' ? this.repo.clock.now() : null } },
        { session },
      );
      if (!result.matchedCount) throw new NotFoundException();
      return { saved: true };
    });
  }
  readAll(identity: AuthenticatedIdentity) {
    return this.repo.write(identity, async (session) => {
      const workspaceId = await this.repo.workspace(identity.userId, session);
      await this.repo.collection('notifications').updateMany(
        {
          recipient: identity.userId,
          readAt: null,
          $or: [{ workspaceId }, { workspaceId: { $exists: false } }],
        },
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
    if (row.workspaceId)
      await this.repo.read(async (session) => {
        if (row.workspaceId !== (await this.repo.workspace(identity.userId, session)))
          throw new NotFoundException();
      });
    return row;
  }
  async context(identity: AuthenticatedIdentity, id: string) {
    const row = await this.owned(identity, id);
    if (['streak-protected', 'competition-penalty'].includes(row.type))
      return {
        id,
        version: row.version,
        actions: [],
        route: row.route ?? '/app/challenges?tab=rewards',
        obsolete: false,
      };
    if (row.type.startsWith('research-')) {
      const available = await this.researchCurrent(identity, row);
      return {
        id,
        version: row.version,
        actions: [],
        route: available ? row.route : '/app/notifications',
        obsolete: !available,
      };
    }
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
    if (
      actions.includes('accept') &&
      row.type === 'competition-invitation' &&
      (await this.repo
        .collection('competitions')
        .findOne({ _id: row.reference, mode: 'high-stakes' }, { projection: { _id: 1 } }))
    )
      actions = [];
    return {
      id,
      version: row.version,
      actions,
      route: row.type.startsWith('friend-')
        ? '/app/friends'
        : '/app/competitions?competition=' + encodeURIComponent(row.reference),
    };
  }
  async researchCurrent(identity: AuthenticatedIdentity, row: SocialNotification) {
    if (row.obsoleteAt) return false;
    if (row.expiresAt && row.expiresAt <= this.repo.clock.now()) return false;
    if (row.type === 'research-reminder')
      return this.repo.read(async (session) => {
        const workspaceId = await this.repo.workspace(identity.userId, session);
        if (workspaceId !== row.workspaceId) return false;
        const job = await this.repo.connection
          .collection<ReminderJob>('notification_reminders')
          .findOne({ _id: row.sourceKey?.replace(/^reminder:/, '') ?? '' }, { session });
        const prefs =
          (await this.repo.connection
            .collection<NoticePreferences>('notification_preferences')
            .findOne({ _id: noticeKey(identity.userId, workspaceId) }, { session })) ??
          defaultPreferences(identity.userId, workspaceId);
        const user = await this.repo.user(identity.userId, session);
        return !!job && this.reminders.current(job, prefs, user.timezone, session);
      });
    if (row.type !== 'research-ready') return true;
    return this.repo.read(async (session) => {
      const workspaceId = await this.repo.workspace(identity.userId, session);
      if (workspaceId !== row.workspaceId) return false;
      const states = await researchNoticeState(this.repo.connection, session, { workspaceId });
      const key = row.sourceKey?.replace(/:\d+$/, '');
      const transition = key
        ? await this.repo.connection
            .collection<NotificationTransition>('notification_transitions')
            .findOne({ _id: 'transition:' + noticeKey(workspaceId, key) }, { session })
        : null;
      return (
        !!key &&
        states.get(key)?.ready === true &&
        transition?.ready === true &&
        String(transition.version) === row.sourceKey?.split(':').at(-1)
      );
    });
  }
  async claimPresentations(identity: AuthenticatedIdentity, ids: string[], since: string) {
    return this.repo.write(identity, async (session) => {
      const workspaceId = await this.repo.workspace(identity.userId, session);
      const prefs =
        (await this.repo.connection
          .collection<NoticePreferences>('notification_preferences')
          .findOne({ _id: noticeKey(identity.userId, workspaceId) }, { session })) ??
        defaultPreferences(identity.userId, workspaceId);
      const rows = await this.repo
        .collection('notifications')
        .find(
          {
            _id: { $in: ids },
            $and: [this.origin(identity)],
            recipient: identity.userId,
            presentedAt: { $exists: false },
            createdAt: { $gte: new Date(since) },
            $or: [{ workspaceId }, { workspaceId: { $exists: false } }],
          },
          { session },
        )
        .sort({ category: 1, createdAt: 1, _id: 1 })
        .limit(20)
        .toArray();
      rows.sort(
        (a, b) => Number(b.category === 'milestones') - Number(a.category === 'milestones'),
      );
      const result = [];
      const states = rows.some((r) => r.type === 'research-ready')
        ? await researchNoticeState(this.repo.connection, session, { workspaceId })
        : null;
      for (const row of rows) {
        if (row.obsoleteAt) continue;
        // Competition victories retain their separate durable claim and queue.
        if (row.type === 'competition-completed' && row.victory) continue;
        const channels = row.reminderKind
          ? reminderChannels(prefs, row.reminderKind, identity.user.timezone)
          : prefs.categories[row.category ?? 'social'];
        const isQuiet = row.reminderKind
          ? reminderQuiet(this.repo.clock.now(), prefs, identity.user.timezone)
          : quiet(this.repo.clock.now(), identity.user.timezone, prefs);
        if (!channels.inApp && (!channels.desktop || isQuiet)) continue;
        if (row.type === 'research-ready') {
          if (!states?.get(row.sourceKey!.replace(/:\d+$/, ''))?.ready) continue;
          const key = row.sourceKey!.replace(/:\d+$/, '');
          const transition = await this.repo.connection
            .collection<NotificationTransition>('notification_transitions')
            .findOne({ _id: 'transition:' + noticeKey(workspaceId, key) }, { session });
          if (!transition?.ready || String(transition.version) !== row.sourceKey!.split(':').at(-1))
            continue;
        }
        if (row.expiresAt && row.expiresAt <= this.repo.clock.now()) continue;
        if (row.type === 'research-reminder') {
          const job = await this.repo.connection
            .collection<ReminderJob>('notification_reminders')
            .findOne({ _id: row.sourceKey?.replace(/^reminder:/, '') ?? '' }, { session });
          if (
            !job ||
            !(await this.reminders.current(job, prefs, identity.user.timezone, session))
          ) {
            await this.repo
              .collection('notifications')
              .updateOne(
                { _id: row._id },
                { $set: { obsoleteAt: this.repo.clock.now() } },
                { session },
              );
            continue;
          }
        }
        const changed = await this.repo
          .collection('notifications')
          .updateOne(
            { _id: row._id, recipient: identity.userId, presentedAt: { $exists: false } },
            { $set: { presentedAt: this.repo.clock.now() } },
            { session },
          );
        if (changed.modifiedCount)
          result.push({
            id: row._id,
            title: row.title,
            description: row.description ?? '',
            milestone:
              row.category === 'milestones' &&
              !['streak-protected', 'competition-penalty'].includes(row.type),
            reminderKind: row.reminderKind,
            reminderSoundAllowed: row.type === 'research-reminder' && !isQuiet,
            positive: !!row.positive,
            desktopDetails: prefs.desktopDetails ?? false,
            desktopTitle:
              row.type === 'competition-penalty'
                ? 'High Stakes result'
                : row.type === 'streak-protected'
                  ? 'Streak protected'
                  : row.sourceKey?.startsWith('challenge-completed:')
                    ? 'Challenge completed'
                    : row.reminderKind === 'tasks'
                      ? row.title
                      : row.reminderKind === 'streak'
                        ? 'Streak at risk'
                        : row.reminderKind === 'meetings'
                          ? 'Upcoming supervisor meeting'
                          : row.type === 'friend-request'
                            ? 'New friend request'
                            : row.sourceKey?.startsWith('checkpoint-validated:')
                              ? row.positive
                                ? 'Checkpoint revalidated'
                                : 'Checkpoint validated'
                              : row.sourceKey?.startsWith('level-completed:')
                                ? row.positive
                                  ? 'Level revalidated'
                                  : 'Level completed'
                                : row.sourceKey?.startsWith('checkpoint:')
                                  ? 'Checkpoint ready for validation'
                                  : row.sourceKey?.startsWith('level:')
                                    ? row.title.startsWith('Ready for revalidation')
                                      ? 'Level ready for revalidation'
                                      : 'Level ready for validation'
                                    : row.sourceKey?.startsWith('goal:')
                                      ? 'Goal ready for validation'
                                      : row.reminderKind === 'goals'
                                        ? 'Goal deadline approaching'
                                        : row.reminderKind === 'competitions'
                                          ? 'Competition deadline approaching'
                                          : row.category === 'milestones'
                                            ? 'Research milestone'
                                            : 'PhD Quest update',
            route:
              row.route ?? (row.type.startsWith('friend-') ? '/app/friends' : '/app/competitions'),
            toast: channels.inApp,
            desktop: channels.desktop && !isQuiet,
          });
      }
      return { items: result };
    });
  }
}
