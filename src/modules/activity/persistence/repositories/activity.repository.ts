import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection, mongo } from 'mongoose';
import { researchActivityFilter, researchFilter } from '../../../../database/research-scope';
import type { ResearchContext } from '../../../../database/research-scope';
import {
  reconcileRewards,
  protectedDates,
} from '../../../challenges/business/services/challenge-rewards';
import { streaks as calculateStreaks } from '../../../daily-activity/business/services/streaks';
import type { ActivityEventType, RecordedEventType } from '../../api/dtos/activity.dto';
import type {
  ActivityBuckets,
  ActivityEventRecord,
  ActivityStreakRecord,
} from '../interfaces/activity-record.interface';

type Stage = mongo.Document;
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
  constructor(@InjectConnection() private readonly connection: Connection) {}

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
      reconcileRewards(this.connection, session, research, at, timezone),
    );
    const protections = await protectedDates(this.connection, undefined, research);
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
    const actual = protections.length
      ? await this.connection
          .collection('daily_activity')
          .find(
            researchActivityFilter(research, {
              date: { $lte: today },
              taskCompletionCount: { $gt: 0 },
            }),
            { projection: { date: 1 } },
          )
          .toArray()
      : [];
    const adjusted = protections.length
      ? calculateStreaks(
          actual.map((r) => r.date as string),
          today,
          protections,
        )
      : null;
    return {
      firstDate: run?.first ?? null,
      currentStreak: adjusted?.currentStreak ?? run?.current ?? 0,
      longestStreak: adjusted?.longestStreak ?? run?.longest ?? 0,
      dates: result?.dates.map((d) => d.date) ?? [],
    };
  }
  protected(from: string, to: string, research: ResearchContext) {
    return protectedDates(this.connection, undefined, research, from, to);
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
