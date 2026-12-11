import { Injectable } from '@nestjs/common';
import { Types } from 'mongoose';
import type { ClientSession, mongo } from 'mongoose';
import { SocialRepository, pageInfo } from '../../persistence/repositories/social.repository';
import type { LeaderboardQuery } from '../../api/dtos/social.dto';
import type { AuthenticatedIdentity } from '../../../auth/api/contracts/auth-context';
import { ApplicationClock } from '../../../../common/application-clock';
import { dayBoundaries } from '../../../activity/business/services/activity-calendar';
import { ranked } from '../../../competitions/business/services/competition-rules';
import type { UserRecord } from '../../../users/persistence/interfaces/user.interface';
import { UserStatus } from '../../../users/persistence/enums/user-status.enum';
import type {
  WorkspaceRecord,
  MembershipRecord,
} from '../../../workspaces/persistence/interfaces/workspace.interface';
import {
  WorkspaceType,
  WorkspaceMembershipStatus,
  WorkspaceRole,
} from '../../../workspaces/persistence/enums/workspace.enums';
type Aggregate = { _id: Types.ObjectId; value: number; firstAt?: Date; current?: number };
@Injectable()
export class SocialStatisticsService {
  constructor(
    private readonly repo: SocialRepository,
    private readonly clock: ApplicationClock,
  ) {}
  boundaries(period: 'weekly' | 'monthly' | 'all') {
    const now = this.clock.now(),
      today = this.clock.dateAt(now),
      day = new Date(today + 'T00:00:00Z');
    const from =
      period === 'all'
        ? '1900-01-01'
        : period === 'monthly'
          ? today.slice(0, 8) + '01'
          : new Date(day.getTime() - day.getUTCDay() * 86400000).toISOString().slice(0, 10);
    const end =
      period === 'weekly'
        ? new Date(Date.parse(from + 'T00:00:00Z') + 6 * 86400000).toISOString().slice(0, 10)
        : period === 'monthly'
          ? new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 0))
              .toISOString()
              .slice(0, 10)
          : today;
    return {
      from,
      to: today,
      end,
      fromInstant: dayBoundaries([from], this.clock.timezone)[0],
      through: now,
      timezone: this.clock.timezone,
      period,
    };
  }
  async profile(identity: AuthenticatedIdentity, userId: string) {
    await this.repo.read(async (session) => {
      if (userId !== identity.userId)
        await this.repo.requireFriend(identity.userId, userId, session);
      await this.repo.workspace(userId, session);
    });
    const rows = await this.stats([userId], this.boundaries('all'));
    await this.repo.read(async (session) => {
      if (userId !== identity.userId)
        await this.repo.requireFriend(identity.userId, userId, session);
      await this.repo.workspace(userId, session);
    });
    return rows[0];
  }
  async leaderboard(identity: AuthenticatedIdentity, query: LeaderboardQuery) {
    const ids = await this.repo.read(async (session) => {
      const friendships = await this.repo
        .collection('friendships')
        .find({ users: identity.userId, status: 'accepted' }, { session, projection: { users: 1 } })
        .limit(500)
        .toArray();
      return [
        identity.userId,
        ...friendships.flatMap((row) => row.users.filter((id) => id !== identity.userId)),
      ];
    });
    const boundary = this.boundaries(query.period),
      allRows = await this.stats(ids, boundary);
    const authorized = await this.repo.read(async (session) => {
      const current = await this.repo
        .collection('friendships')
        .find({ users: identity.userId, status: 'accepted' }, { session, projection: { users: 1 } })
        .limit(500)
        .toArray();
      return new Set([identity.userId, ...current.flatMap((row) => row.users)]);
    });
    const rows = allRows.filter((row) => authorized.has(row.userId));
    const ranking = ranked(
      rows.map((row) => ({
        ...row,
        score: row.metrics[query.metric] ?? 0,
        eligible: row.metrics[query.metric] !== null,
      })),
    ).map(({ score, eligible: _eligible, ...row }) => ({
      ...row,
      value: row.metrics[query.metric] === null ? null : score,
    }));
    const filtered = ranking.filter(
      (row) => !query.search || row.displayName.toLowerCase().includes(query.search.toLowerCase()),
    );
    return {
      period: {
        from: boundary.from,
        to: boundary.end,
        asOf: boundary.through,
        timezone: boundary.timezone,
        type: query.period,
        weekStartsOn: 0,
      },
      metric: query.metric,
      units:
        query.metric === 'focus'
          ? 'measured-seconds'
          : query.metric === 'streak'
            ? 'days'
            : 'count',
      items: filtered.slice((query.page - 1) * query.pageSize, query.page * query.pageSize),
      pagination: pageInfo(query.page, query.pageSize, filtered.length),
      coverage: 'retained-history-only',
    };
  }
  private async stats(
    userIds: string[],
    period: ReturnType<SocialStatisticsService['boundaries']>,
    session?: ClientSession,
  ) {
    // This is the dedicated cross-account aggregate boundary. Its callers authorize
    // self/accepted friends first; research repositories/guards are never bypassed.
    const users = await this.repo.connection
      .collection<UserRecord>('auth_users')
      .find(
        {
          _id: { $in: userIds.map((id) => new Types.ObjectId(id)) },
          status: UserStatus.Active,
          emailVerifiedAt: { $type: 'date' },
        },
        { session, projection: { displayName: 1 } },
      )
      .toArray();
    const workspaces = await this.repo.connection
      .collection<WorkspaceRecord>('workspaces')
      .find(
        { createdBy: { $in: users.map((u) => u._id) }, type: WorkspaceType.PERSONAL },
        { session, projection: { createdBy: 1 } },
      )
      .toArray();
    const memberships = await this.repo.connection
      .collection<MembershipRecord>('workspace_memberships')
      .find(
        {
          workspaceId: { $in: workspaces.map((w) => w._id) },
          status: WorkspaceMembershipStatus.ACTIVE,
          role: WorkspaceRole.OWNER,
        },
        { session, projection: { workspaceId: 1, userId: 1 } },
      )
      .toArray();
    const pairs = workspaces
      .filter((w) =>
        memberships.some(
          (m) =>
            m.workspaceId.toString() === w._id.toString() &&
            m.userId.toString() === w.createdBy.toString(),
        ),
      )
      .map((w) => ({ workspaceId: w._id, userId: w.createdBy }));
    const ws = pairs.map((p) => p.workspaceId),
      personal = { $or: pairs.length ? pairs : [{ workspaceId: null, userId: null }] },
      workspace = { workspaceId: { $in: ws } },
      at = { $gte: period.fromInstant, $lte: period.through };
    const aggregate = (collection: string, pipeline: mongo.Document[]) =>
      this.repo.connection
        .collection(collection)
        .aggregate<Aggregate>(pipeline, { session, maxTimeMS: 15000 })
        .toArray();
    const xp = await aggregate('xp_transactions', [
      { $match: { $and: [personal, { awardedAt: at }] } },
      {
        $group: {
          _id: '$workspaceId',
          value: { $sum: '$amount' },
          firstAt: { $min: '$awardedAt' },
        },
      },
    ]);
    const tasks = await aggregate('weekly_plans', [
      { $match: workspace },
      { $unwind: '$tasks' },
      { $match: { 'tasks.firstCompletedAt': { $type: 'date', $lte: period.through } } },
      {
        $project: {
          workspaceId: 1,
          key: { $concat: ['$weekId', ':', '$tasks.id'] },
          at: '$tasks.firstCompletedAt',
        },
      },
      {
        $unionWith: {
          coll: 'xp_transactions',
          pipeline: [
            {
              $match: {
                $and: [
                  personal,
                  { sourceType: 'task_completion', awardedAt: { $lte: period.through } },
                ],
              },
            },
            { $project: { workspaceId: 1, key: '$sourceId', at: '$awardedAt' } },
          ],
        },
      },
      { $group: { _id: { workspace: '$workspaceId', key: '$key' }, at: { $min: '$at' } } },
      { $match: { at } },
      { $group: { _id: '$_id.workspace', value: { $sum: 1 }, firstAt: { $min: '$at' } } },
    ]);
    const focus = await aggregate('focus_sessions', [
      {
        $match: {
          $and: [
            personal,
            {
              endedAt: at,
              kind: { $ne: 'break' },
              discardedAt: null,
              $or: [{ state: 'stopped' }, { state: { $exists: false } }],
            },
          ],
        },
      },
      {
        $group: {
          _id: '$workspaceId',
          value: { $sum: '$focusedSeconds' },
          firstAt: { $min: '$endedAt' },
        },
      },
    ]);
    const goals = await aggregate('goals', [
      { $match: { ...workspace, firstCompletedAt: at } },
      {
        $group: { _id: '$workspaceId', value: { $sum: 1 }, firstAt: { $min: '$firstCompletedAt' } },
      },
    ]);
    const todayOrdinal = Date.parse(period.to + 'T00:00:00Z') / 86400000;
    const streak = await aggregate('daily_activity', [
      {
        $match: {
          $and: [
            personal,
            { date: { $gte: period.from, $lte: period.to }, taskCompletionCount: { $gt: 0 } },
          ],
        },
      },
      { $group: { _id: { workspace: '$workspaceId', date: '$date' } } },
      {
        $set: {
          day: {
            $divide: [
              { $toLong: { $dateFromString: { dateString: '$_id.date', timezone: 'UTC' } } },
              86400000,
            ],
          },
        },
      },
      {
        $setWindowFields: {
          partitionBy: '$_id.workspace',
          sortBy: { day: 1 },
          output: { n: { $documentNumber: {} } },
        },
      },
      {
        $group: {
          _id: { workspace: '$_id.workspace', run: { $subtract: ['$day', '$n'] } },
          length: { $sum: 1 },
          end: { $max: '$day' },
        },
      },
      {
        $group: {
          _id: '$_id.workspace',
          value: { $max: '$length' },
          current: { $max: { $cond: [{ $gte: ['$end', todayOrdinal - 1] }, '$length', 0] } },
        },
      },
    ]);
    const achievements = await aggregate('achievements', [
      { $match: { $and: [personal, { unlockedAt: { $type: 'date', $lte: period.through } }] } },
      { $group: { _id: '$workspaceId', value: { $sum: 1 } } },
    ]);
    const levels = await aggregate('roadmap_levels', [
      { $match: { ...workspace, status: { $in: ['current', 'completed'] } } },
      { $set: { isCurrent: { $cond: [{ $eq: ['$status', 'current'] }, 1, 0] } } },
      { $sort: { isCurrent: -1, levelNumber: -1 } },
      {
        $group: {
          _id: '$workspaceId',
          value: { $first: { $ifNull: ['$displayNumber', '$levelNumber'] } },
        },
      },
    ]);
    const initialized = await this.repo.connection
      .collection<{ workspaceId: Types.ObjectId }>('_application_control')
      .find(
        { ...workspace, 'journeyInitialization.initializedAt': { $type: 'date' } },
        { session, projection: { workspaceId: 1, journeyInitialization: 1 } },
      )
      .toArray();
    const get = (rows: Aggregate[], id: string) => rows.find((r) => r._id.toString() === id);
    return users.map((user) => {
      const pair = pairs.find((p) => p.userId.toString() === user._id.toString()),
        id = pair?.workspaceId.toString() ?? '',
        available =
          !!id &&
          (initialized.some((row) => row.workspaceId.toString() === id) ||
            [xp, tasks, focus, goals, streak].some((rows) => !!get(rows, id)));
      const metrics = {
        xp: available ? (get(xp, id)?.value ?? 0) : null,
        tasks: available ? (get(tasks, id)?.value ?? 0) : null,
        focus: available ? (get(focus, id)?.value ?? 0) : null,
        goals: available ? (get(goals, id)?.value ?? 0) : null,
        streak: available ? (get(streak, id)?.value ?? 0) : null,
      };
      const level = get(levels, id);
      return {
        userId: user._id.toString(),
        displayName: String(user.displayName),
        avatar: {
          type: 'initials',
          text: String(user.displayName)
            .trim()
            .split(/\s+/)
            .map((s) => s[0])
            .slice(0, 2)
            .join(''),
        },
        metrics,
        currentStreak: available ? (get(streak, id)?.current ?? 0) : null,
        researchLevel: level?.value ?? null,
        unlockedAchievements: available ? (get(achievements, id)?.value ?? 0) : null,
        coverage: {
          available,
          completeHistory: false,
          zeroMeaning: 'no-retained-qualifying-records',
          taskHistory: 'first-markers-or-task-xp-receipts',
          focus: 'finalized-measured-seconds-excluding-breaks-and-corrections',
          goals: 'retained-first-validation-markers',
        },
      };
    });
  }
}
