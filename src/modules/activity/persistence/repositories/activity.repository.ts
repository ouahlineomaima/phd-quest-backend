import { AuthSettings } from '../../../../auth/auth-settings';
import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection, mongo } from 'mongoose';
import { researchActivityFilter, researchFilter } from '../../../../database/research-scope';
import type { ResearchContext } from '../../../../database/research-scope';
import {
  reconcileRewards,
  protectedDates,
} from '../../../challenges/business/services/challenge-rewards';
import {
  personalStreakView,
  weekStart,
  plusDays,
  localDay,
} from '../../../daily-activity/business/services/personal-streak';
import type {
  ActivityEventType,
  RecordedEventType,
  WeeklyStreakPeriod,
} from '../../api/dtos/activity.dto';
import type {
  ActivityBuckets,
  ActivityEventRecord,
  ActivityStreakRecord,
} from '../interfaces/activity-record.interface';

type Stage = mongo.Document;
type StreakControlRecord = {
  sourceId: string;
  policy: { mode: 'daily' | 'weekly'; restDays: number };
  periodStart: string;
  periodEnd: string;
  outcome: string;
  actualDays: number;
  current: number;
  longest: number;
  endedAt: string;
};
const TYPES: RecordedEventType[] = ['xp', 'task', 'focus', 'goal', 'checkpoint'];
const dated = (field: string, at: Date) => ({ [field]: { $type: 'date', $lte: at } });
// Explicit public projection: no owner fields, credentials, timer leases or raw records.
function event(
  type: RecordedEventType,
  id: unknown,
  at: unknown,
  label: unknown,
  values: Stage = {},
): Stage {
  return {
    $project: {
      _id: 0,
      id: { $concat: [type + ':', { $toString: id }] },
      type: { $literal: type },
      occurredAt: at,
      label: { $ifNull: [label, 'Recorded activity'] },
      xpEarned: { $literal: 0 },
      tasksCompleted: { $literal: 0 },
      focusSeconds: { $literal: 0 },
      ...values,
    },
  };
}
@Injectable()
export class ActivityRepository {
  constructor(
    @InjectConnection() private readonly connection: Connection,
    private readonly settings: AuthSettings,
  ) {}

  private source(
    type: RecordedEventType,
    research: ResearchContext,
    at: Date,
  ): { collection: string; pipeline: Stage[] } {
    const personal = (query: Stage = {}) => researchActivityFilter(research, query);
    const workspace = (query: Stage = {}) => researchFilter(research, query);
    switch (type) {
      case 'xp':
        return {
          collection: 'xp_transactions',
          pipeline: [
            { $match: personal(dated('awardedAt', at)) },
            event(type, '$_id', '$awardedAt', '$description', { xpEarned: '$amount' }),
          ],
        };
      case 'task':
        return {
          collection: 'weekly_plans',
          pipeline: [
            { $match: workspace() },
            { $unwind: '$tasks' },
            { $match: dated('tasks.firstCompletedAt', at) },
            {
              $project: {
                _id: 0,
                key: { $concat: ['$weekId', ':', '$tasks.id'] },
                occurredAt: '$tasks.firstCompletedAt',
              },
            },
            {
              $unionWith: {
                coll: 'xp_transactions',
                pipeline: [
                  {
                    $match: personal({ sourceType: 'task_completion', ...dated('awardedAt', at) }),
                  },
                  { $project: { _id: 0, key: '$sourceId', occurredAt: '$awardedAt' } },
                ],
              },
            },
            // Stable weekId:taskId deduplication, including deleted rewarded tasks.
            { $group: { _id: '$key', occurredAt: { $min: '$occurredAt' } } },
            event(
              type,
              '$_id',
              '$occurredAt',
              { $literal: 'Task first completed' },
              { tasksCompleted: { $literal: 1 } },
            ),
          ],
        };
      case 'focus':
        return {
          collection: 'focus_sessions',
          pipeline: [
            {
              $match: personal({
                ...dated('endedAt', at),
                kind: { $ne: 'break' },
                discardedAt: null,
                $or: [{ state: 'stopped' }, { state: { $exists: false } }],
              }),
            },
            event(
              type,
              '$sessionId',
              '$endedAt',
              { $ifNull: ['$taskTitle', 'Independent research'] },
              { focusSeconds: '$focusedSeconds' },
            ),
          ],
        };
      case 'goal':
        return {
          collection: 'goals',
          pipeline: [
            { $match: workspace(dated('firstCompletedAt', at)) },
            event(type, '$_id', '$firstCompletedAt', '$title'),
          ],
        };
      case 'checkpoint':
        return {
          collection: 'roadmap_levels',
          pipeline: [
            { $match: workspace() },
            { $unwind: '$checkpoints' },
            { $match: dated('checkpoints.firstValidatedAt', at) },
            event(
              type,
              {
                $concat: [
                  { $toString: '$_id' },
                  ':',
                  { $ifNull: ['$checkpoints.checkpointIdentity', '$checkpoints.id'] },
                ],
              },
              '$checkpoints.firstValidatedAt',
              '$checkpoints.title',
            ),
          ],
        };
    }
  }
  private aggregate<T extends mongo.Document>(collection: string, pipeline: Stage[]) {
    return this.connection
      .collection(collection)
      .aggregate<T>(pipeline, {
        readConcern: { level: 'majority' },
        maxTimeMS: 15000,
      })
      .toArray();
  }
  async buckets(
    type: RecordedEventType,
    boundaries: Date[],
    research: ResearchContext,
    at: Date,
  ): Promise<ActivityBuckets> {
    const source = this.source(type, research, at);
    const value = type === 'xp' ? '$xpEarned' : type === 'focus' ? '$focusSeconds' : 1;
    const [result] = await this.aggregate<{
      first: { at: Date }[];
      days: { _id: Date; value: number }[];
    }>(source.collection, [
      ...source.pipeline,
      {
        $facet: {
          first: [{ $group: { _id: null, at: { $min: '$occurredAt' } } }],
          days: [
            {
              $match: {
                occurredAt: { $gte: boundaries[0], $lt: boundaries[boundaries.length - 1] },
              },
            },
            {
              $bucket: {
                groupBy: '$occurredAt',
                boundaries,
                default: 'outside',
                output: { value: { $sum: value } },
              },
            },
          ],
        },
      },
    ]);
    return { type, firstAt: result?.first[0]?.at ?? null, days: result?.days ?? [] };
  }
  async streaks(
    from: string,
    to: string,
    today: string,
    research: ResearchContext,
    at = new Date(),
    timezone = 'Africa/Casablanca',
  ): Promise<ActivityStreakRecord> {
    await this.connection.transaction((session) =>
      reconcileRewards(
        this.connection,
        session,
        research,
        at,
        timezone,
        this.settings.value.notifications,
      ),
    );
    const [result] = await this.aggregate<{
      runs: { first: string; longest: number; current: number }[];
      dates: { date: string }[];
    }>('daily_activity', [
      {
        $match: researchActivityFilter(research, {
          date: { $gte: '1900-01-01', $lte: today },
          taskCompletionCount: { $gt: 0 },
        }),
      },
      // Match calendarOrdinal's rejection of invalid legacy calendar dates.
      {
        $set: {
          calendarAt: {
            $dateFromString: {
              dateString: '$date',
              format: '%Y-%m-%d',
              timezone: 'UTC',
              onError: null,
              onNull: null,
            },
          },
        },
      },
      {
        $match: {
          $expr: {
            $eq: [
              {
                $dateToString: {
                  date: '$calendarAt',
                  format: '%Y-%m-%d',
                  timezone: 'UTC',
                  onNull: null,
                },
              },
              '$date',
            ],
          },
        },
      },
      {
        $facet: {
          runs: [
            { $setWindowFields: { sortBy: { date: 1 }, output: { n: { $documentNumber: {} } } } },
            {
              $set: {
                run: {
                  $subtract: [
                    {
                      $dateDiff: {
                        startDate: new Date('1900-01-01T00:00:00Z'),
                        endDate: '$calendarAt',
                        unit: 'day',
                      },
                    },
                    '$n',
                  ],
                },
              },
            },
            {
              $group: {
                _id: '$run',
                start: { $min: '$date' },
                end: { $max: '$date' },
                length: { $sum: 1 },
              },
            },
            {
              $group: {
                _id: null,
                first: { $min: '$start' },
                longest: { $max: '$length' },
                current: {
                  $max: {
                    $cond: [
                      {
                        $gte: [
                          '$end',
                          new Date(Date.parse(today + 'T00:00:00Z') - 86400000)
                            .toISOString()
                            .slice(0, 10),
                        ],
                      },
                      '$length',
                      0,
                    ],
                  },
                },
              },
            },
          ],
          dates: [
            { $match: { date: { $gte: from, $lte: to } } },
            { $project: { _id: 0, date: 1 } },
          ],
        },
      },
    ]);
    const run = result?.runs[0];
    const personal = await personalStreakView(this.connection, research, at, timezone);
    return {
      firstDate: run?.first ?? null,
      currentStreak: personal.currentStreak,
      longestStreak: personal.longestStreak,
      mode: personal.mode,
      unit: personal.unit,
      dates: result?.dates.map((d) => d.date) ?? [],
    };
  }
  protected(from: string, to: string, research: ResearchContext) {
    return protectedDates(this.connection, undefined, research, from, to);
  }
  async restDays(from: string, to: string, research: ResearchContext) {
    const rows = await this.connection
      .collection<{ date: string }>('personal_challenge_credits')
      .find(
        {
          workspaceId: research.workspaceId,
          userId: research.userId,
          kind: 'rest-consumption',
          date: { $gte: from, $lte: to },
        },
        { projection: { date: 1 } },
      )
      .limit(366)
      .toArray();
    return rows.map((r) => r.date);
  }
  async weeklyPeriods(from: string, to: string, today: string, research: ResearchContext) {
    const owner = { workspaceId: research.workspaceId, userId: research.userId },
      controls = this.connection.collection<StreakControlRecord>('personal_challenge_credits');
    const rows = await controls
      .find(
        {
          ...owner,
          kind: 'streak-period',
          challengeId: 'streak:period:weekly',
          date: { $gte: weekStart(from), $lte: plusDays(weekStart(to), 6) },
        },
        { projection: { periodStart: 1, periodEnd: 1, outcome: 1, actualDays: 1, policy: 1 } },
      )
      .limit(54)
      .toArray();
    const periods: WeeklyStreakPeriod[] = rows.map((r) => ({
      from: r.periodStart,
      to: r.periodEnd,
      status:
        r.outcome === 'active'
          ? 'qualified'
          : r.outcome === 'freeze'
            ? 'protected'
            : 'unsuccessful',
      activeDays: Number(r.actualDays),
      requiredDays: 7 - Number(r.policy.restDays),
    }));
    const state = await controls.findOne(
      { ...owner, kind: 'streak-state', challengeId: 'streak', sourceId: 'state' },
      { projection: { policy: 1 } },
    );
    if (
      state?.policy.mode === 'weekly' &&
      weekStart(today) <= to &&
      plusDays(weekStart(today), 6) >= from
    ) {
      const activeDays = await this.connection.collection('daily_activity').countDocuments({
        workspaceId: new mongo.ObjectId(research.workspaceId),
        userId: new mongo.ObjectId(research.userId),
        taskCompletionCount: { $gt: 0 },
        date: { $gte: weekStart(today), $lte: today },
      });
      periods.push({
        from: weekStart(today),
        to: plusDays(weekStart(today), 6),
        status: 'ongoing',
        activeDays,
        requiredDays: 7 - Number(state.policy.restDays),
      });
    }
    return periods;
  }
  async streakHistory(
    page: number,
    pageSize: number,
    research: ResearchContext,
    at: Date,
    timezone: string,
    mode?: 'daily' | 'weekly',
  ) {
    const owner = { workspaceId: research.workspaceId, userId: research.userId },
      controls = this.connection.collection<StreakControlRecord>('personal_challenge_credits');
    const filter = { ...owner, kind: 'streak-segment', ...(mode ? { 'policy.mode': mode } : {}) };
    const total = await controls.countDocuments(filter);
    const rows = await controls
      .find(filter, { projection: { sourceId: 1, policy: 1, current: 1, longest: 1, endedAt: 1 } })
      .sort({ endedAt: -1, _id: -1 })
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .toArray();
    const first = await this.connection.collection('daily_activity').findOne(
      {
        workspaceId: new mongo.ObjectId(research.workspaceId),
        userId: new mongo.ObjectId(research.userId),
        taskCompletionCount: { $gt: 0 },
      },
      { sort: { date: 1 }, projection: { date: 1 } },
    );
    const view = await personalStreakView(this.connection, research, at, timezone);
    const from = (id: string, end: string) => {
      const date = id === 'legacy' ? (first?.date as string | undefined) : id.slice(-10);
      return date && /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= end ? date : null;
    };
    return {
      reconciliationPending: view.reconciliationPending,
      current: {
        id: view.segmentId,
        mode: view.mode,
        unit: view.unit,
        from: from(view.segmentId, localDay(at, timezone)),
        to: localDay(at, timezone),
        current: true,
        finalCount: view.currentStreak,
        longestCount: view.longestStreak,
      },
      items: rows.map((r) => ({
        id: r.sourceId,
        mode: r.policy.mode,
        unit: r.policy.mode === 'weekly' ? 'weeks' : 'days',
        from: from(r.sourceId, r.endedAt),
        to: r.endedAt,
        current: false,
        finalCount: Number(r.current),
        longestCount: Number(r.longest),
      })),
      pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
    };
  }
  async events(
    type: ActivityEventType,
    start: Date,
    end: Date,
    page: number,
    pageSize: number,
    research: ResearchContext,
    at: Date,
  ) {
    const types = type === 'all' ? TYPES : [type];
    const first = this.source(types[0], research, at);
    const inDay: Stage = { $match: { occurredAt: { $gte: start, $lt: end } } };
    const pipeline: Stage[] = [...first.pipeline, inDay];
    for (const other of types.slice(1)) {
      const source = this.source(other, research, at);
      pipeline.push({
        $unionWith: { coll: source.collection, pipeline: [...source.pipeline, inDay] },
      });
    }
    const [result] = await this.aggregate<{
      items: ActivityEventRecord[];
      count: { total: number }[];
    }>(first.collection, [
      ...pipeline,
      {
        $facet: {
          items: [
            { $sort: { occurredAt: -1, id: 1 } },
            { $skip: (page - 1) * pageSize },
            { $limit: pageSize },
          ],
          count: [{ $count: 'total' }],
        },
      },
    ]);
    return { items: result?.items ?? [], total: result?.count[0]?.total ?? 0 };
  }
}
