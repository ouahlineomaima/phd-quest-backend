import { createHash, randomUUID } from 'node:crypto';
import type { ClientSession, Connection, mongo } from 'mongoose';
import type { ResearchContext } from '../../../../database/research-scope';
import { researchActivityFilter, researchFilter } from '../../../../database/research-scope';
import { challengeStatus, challengeProgress } from './challenge-policy';
import { publishChallengeCompletion } from './challenge-completion';
import { issueChallengeReward } from './challenge-rewards';
import type {
  PersonalChallenge,
  ChallengeMetric,
} from '../../persistence/interfaces/challenge.interface';
type Stage = mongo.Document;
export const challengeOwner = (context: ResearchContext) => ({
  workspaceId: context.workspaceId,
  userId: context.userId,
});
function source(
  row: PersonalChallenge,
  context: ResearchContext,
  at: Date,
  taskReceipt = false,
): { collection: string; pipeline: Stage[] } {
  const until = new Date(Math.min(at.getTime(), row.endAt.getTime() - 1));
  const period = (field: string) => ({
    [field]: { $gte: row.startAt, $lt: row.endAt, $lte: until },
  });
  const project = (id: unknown, time: unknown, value: unknown = 1) => ({
    $project: {
      _id: 0,
      sourceId: { $toString: id },
      occurredAt: time,
      value: typeof value === 'number' ? { $literal: value } : value,
    },
  });
  switch (row.metric) {
    case 'tasks':
    case 'days':
      return {
        collection: taskReceipt ? 'xp_transactions' : 'weekly_plans',
        pipeline: [
          ...(taskReceipt
            ? [
                {
                  $match: researchActivityFilter(context, {
                    sourceType: 'task_completion',
                    ...period('awardedAt'),
                  }),
                },
                project('$sourceId', '$awardedAt'),
              ]
            : [
                {
                  $match: researchFilter(context, period('tasks.firstCompletedAt')),
                },
                { $unwind: '$tasks' },
                { $match: period('tasks.firstCompletedAt') },
                {
                  $project: {
                    sourceId: { $concat: ['$weekId', ':', '$tasks.id'] },
                    occurredAt: '$tasks.firstCompletedAt',
                    value: { $literal: 1 },
                  },
                },
              ]),
          {
            $group: {
              _id: '$sourceId',
              occurredAt: { $min: '$occurredAt' },
              value: { $first: '$value' },
            },
          },
          {
            $lookup: {
              from: 'xp_transactions',
              let: { source: '$_id' },
              pipeline: [
                {
                  $match: researchActivityFilter(context, {
                    sourceType: 'task_completion',
                    awardedAt: { $type: 'date' },
                  }),
                },
                { $match: { $expr: { $eq: ['$sourceId', '$$source'] } } },
                { $sort: { awardedAt: 1 } },
                { $limit: 1 },
              ],
              as: 'firstReceipt',
            },
          },
          {
            $lookup: {
              from: 'weekly_plans',
              let: {
                week: { $substrBytes: ['$_id', 0, 10] },
                task: { $substrBytes: ['$_id', 11, 300] },
              },
              pipeline: [
                { $match: researchFilter(context) },
                { $match: { $expr: { $eq: ['$weekId', '$$week'] } } },
                { $unwind: '$tasks' },
                {
                  $match: {
                    'tasks.firstCompletedAt': { $type: 'date' },
                    $expr: { $eq: ['$tasks.id', '$$task'] },
                  },
                },
                { $sort: { 'tasks.firstCompletedAt': 1 } },
                { $limit: 1 },
              ],
              as: 'firstMarker',
            },
          },
          {
            $set: {
              occurredAt: {
                $min: [
                  '$occurredAt',
                  { $min: '$firstReceipt.awardedAt' },
                  { $min: '$firstMarker.tasks.firstCompletedAt' },
                ],
              },
            },
          },
          { $match: period('occurredAt') },
          project('$_id', '$occurredAt'),
          ...(row.metric === 'days'
            ? [
                {
                  $set: {
                    sourceId: {
                      $dateToString: {
                        date: '$occurredAt',
                        format: '%Y-%m-%d',
                        timezone: row.timezone,
                      },
                    },
                  },
                },
                { $group: { _id: '$sourceId', occurredAt: { $min: '$occurredAt' } } },
                project('$_id', '$occurredAt'),
                {
                  $lookup: {
                    from: 'daily_activity',
                    let: { date: '$sourceId' },
                    pipeline: [
                      {
                        $match: researchActivityFilter(context, {
                          taskCompletionCount: { $gt: 0 },
                          protected: { $ne: true },
                        }),
                      },
                      { $match: { $expr: { $eq: ['$date', '$$date'] } } },
                      { $limit: 1 },
                    ],
                    as: 'eligible',
                  },
                },
                { $match: { 'eligible.0': { $exists: true } } },
                { $unset: 'eligible' },
              ]
            : []),
        ],
      };
    case 'xp':
      return {
        collection: 'xp_transactions',
        pipeline: [
          {
            $match: researchActivityFilter(context, { ...period('awardedAt'), amount: { $gt: 0 } }),
          },
          project('$_id', '$awardedAt', '$amount'),
        ],
      };
    case 'focus':
      return {
        collection: 'focus_sessions',
        pipeline: [
          {
            $match: researchActivityFilter(context, {
              ...period('endedAt'),
              startedAt: { $gte: row.startAt },
              kind: { $ne: 'break' },
              discardedAt: null,
              $expr: {
                $gt: [
                  { $ifNull: ['$confirmedMilliseconds', { $multiply: ['$focusedSeconds', 1000] }] },
                  0,
                ],
              },
              $or: [{ state: 'stopped' }, { state: { $exists: false } }],
            }),
          },
          project('$sessionId', '$endedAt', {
            $divide: [
              { $ifNull: ['$confirmedMilliseconds', { $multiply: ['$focusedSeconds', 1000] }] },
              3600000,
            ],
          }),
        ],
      };
    case 'goals':
      return {
        collection: 'goals',
        pipeline: [
          { $match: researchFilter(context, period('firstCompletedAt')) },
          project('$_id', '$firstCompletedAt'),
        ],
      };
    case 'checkpoints':
      return {
        collection: 'roadmap_levels',
        pipeline: [
          { $match: researchFilter(context) },
          { $unwind: '$checkpoints' },
          { $match: period('checkpoints.firstValidatedAt') },
          project(
            {
              $concat: [
                { $toString: '$_id' },
                ':',
                { $ifNull: ['$checkpoints.checkpointIdentity', '$checkpoints.id'] },
              ],
            },
            '$checkpoints.firstValidatedAt',
          ),
        ],
      };
    default:
      return { collection: 'weekly_plans', pipeline: [{ $match: { _id: null } }] };
  }
}
export async function trackChallenges(
  connection: Connection,
  session: ClientSession,
  context: ResearchContext,
  at: Date,
  metrics?: readonly ChallengeMetric[],
  celebrate = false,
) {
  if (metrics && !metrics.length) return;
  const owner = challengeOwner(context),
    records = connection.collection<PersonalChallenge>('personal_challenges');
  const active = await records
    .find(
      {
        ...owner,
        ...(metrics ? { metric: { $in: metrics } } : {}),
        $or: [
          { status: { $in: ['active', 'upcoming'] } },
          { status: 'expired', trackingComplete: false },
        ],
        restored: false,
        startAt: { $lte: at },
      },
      { session },
    )
    .sort({ createdAt: 1, _id: 1 })
    .limit(20)
    .toArray();
  for (const row of active) {
    let changed = false;
    if (row.metric !== 'manual') {
      const queries = [
        source(row, context, at),
        ...(['tasks', 'days'].includes(row.metric) ? [source(row, context, at, true)] : []),
      ];
      const candidates = new Map<string, { sourceId: string; occurredAt: Date; value: number }>();
      let saturated = false;
      for (const query of queries) {
        const batch = await connection
          .collection(query.collection)
          .aggregate<{ sourceId: string; occurredAt: Date; value: number }>(
            [
              ...query.pipeline,
              {
                $lookup: {
                  from: 'personal_challenge_credits',
                  let: { source: '$sourceId' },
                  pipeline: [
                    { $match: { ...owner, challengeId: row._id } },
                    { $match: { $expr: { $eq: ['$sourceId', '$$source'] } } },
                    { $limit: 1 },
                  ],
                  as: 'credited',
                },
              },
              { $match: { 'credited.0': { $exists: false } } },
              { $sort: { occurredAt: 1, sourceId: 1 } },
              { $limit: 200 },
              { $unset: 'credited' },
            ],
            { session, maxTimeMS: 10000 },
          )
          .toArray();
        if (batch.length === 200) saturated = true;
        for (const event of batch) {
          const prior = candidates.get(event.sourceId);
          if (!prior || event.occurredAt < prior.occurredAt) candidates.set(event.sourceId, event);
        }
      }
      const events = [...candidates.values()]
        .sort(
          (a, b) =>
            a.occurredAt.getTime() - b.occurredAt.getTime() || a.sourceId.localeCompare(b.sourceId),
        )
        .slice(0, 200);
      const valid = events.filter((e) => Number.isFinite(e.value) && e.value > 0);
      let projected = row.progress;
      const selected = valid.filter((e) => {
        if (row.metric !== 'days' && projected >= row.target) return false;
        projected = challengeProgress(row.metric, projected, e.value);
        return true;
      });
      const inserted = selected.length
        ? await connection.collection('personal_challenge_credits').bulkWrite(
            selected.map((event) => ({
              updateOne: {
                filter: { ...owner, challengeId: row._id, sourceId: event.sourceId },
                update: {
                  $setOnInsert: {
                    ...owner,
                    challengeId: row._id,
                    ...event,
                    metric: row.metric,
                    kind: 'credit',
                  },
                },
                upsert: true,
              },
            })),
            { session, ordered: true },
          )
        : null;
      for (const [index, event] of selected.entries()) {
        if (!inserted?.upsertedIds[index]) continue;
        row.progress = challengeProgress(row.metric, row.progress, event.value);
        row.evidenceCount++;
        row.evidenceDigest = createHash('sha256')
          .update(row.evidenceDigest + JSON.stringify(event))
          .digest('hex');
        changed = true;
      }
      if (row.metric === 'days' && changed) {
        const days = await connection
          .collection('personal_challenge_credits')
          .find(
            { ...owner, challengeId: row._id, kind: 'credit' },
            { session, projection: { sourceId: 1 } },
          )
          .sort({ sourceId: 1 })
          .limit(366)
          .toArray();
        let longest = 0,
          run = 0,
          previous = 0;
        for (const day of days) {
          const ordinal = Date.parse(day.sourceId + 'T00:00:00Z') / 86400000;
          run = ordinal === previous + 1 ? run + 1 : 1;
          previous = ordinal;
          longest = Math.max(longest, run);
        }
        row.progress = longest;
      }
      if (at >= row.endAt && !saturated) {
        row.trackingComplete = true;
        changed = true;
      }
      if (row.progress >= row.target) {
        row.progress = row.target;
        row.status = 'completed';
        row.completedAt = at;
        row.completionEvidence = {
          policyVersion: row.policyVersion,
          target: row.target,
          progress: row.progress,
          evidenceCount: row.evidenceCount,
          evidenceDigest: row.evidenceDigest,
          prospectiveFreezes: row.prospectiveFreezes,
          distribution: 'deferred',
        };
        changed = true;
      }
    }
    const status = row.status === 'completed' ? row.status : challengeStatus(row, at);
    if (status !== row.status) {
      row.status = status;
      changed = true;
    }
    if (changed) {
      await records.updateOne(
        { ...owner, _id: row._id },
        {
          $set: {
            trackingComplete: row.trackingComplete ?? false,
            progress: row.progress,
            status: row.status,
            completedAt: row.completedAt,
            completionEvidence: row.completionEvidence,
            evidenceCount: row.evidenceCount,
            evidenceDigest: row.evidenceDigest,
            updatedAt: at,
            editVersion: randomUUID(),
          },
        },
        { session },
      );
      if (row.status === 'completed' && row.prospectiveFreezes > 0)
        await connection
          .collection('personal_challenge_credits')
          .updateOne(
            { ...owner, challengeId: row._id, kind: 'reservation' },
            { $set: { completionEvidence: row.completionEvidence, completedAt: at } },
            { session },
          );
      if (row.status === 'completed')
        await issueChallengeReward(connection, session, context, row, at);
      if (row.status === 'completed' && celebrate)
        await publishChallengeCompletion(connection, session, context, row, at);
    }
  }
}
