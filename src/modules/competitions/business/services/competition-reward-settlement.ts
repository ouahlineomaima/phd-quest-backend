import type { ClientSession } from 'mongoose';
import type { SocialRepository } from '../../../social/persistence/repositories/social.repository';
import type { NotificationsService } from '../../../notifications/business/services/notifications.service';
import type {
  Competition,
  CompetitionMember,
} from '../../../social/persistence/interfaces/social.interface';
import {
  grantFreezes,
  createCompetitionPenalty,
  settlePenaltyDebts,
} from '../../../challenges/business/services/reward-accounting';
import { reconcileRewardOwner } from '../../../challenges/business/services/challenge-rewards';
import { tiedReward } from './competition-reward-policy';
type Scores = (
  c: Competition,
  at: Date,
  inclusive: boolean,
  session: ClientSession,
  ids: string[],
) => Promise<Map<string, number>>;
export const registeredMember = (c: Competition, m: CompetitionMember) =>
  !!m.acceptedAt &&
  (m.status === 'accepted' ||
    (c.mode === 'high-stakes' &&
      m.status === 'withdrawn' &&
      !!m.withdrawnAt &&
      m.withdrawnAt >= c.startsAt));
/** The competition fence protects immutable cutoff, phase/cursor and all batch writes. */
export async function settleRewardCompetition(
  repo: SocialRepository,
  notices: NotificationsService,
  c: Competition,
  session: ClientSession,
  timezone: string,
  scores: Scores,
  force?: { state: 'completed' | 'cancelled'; reason: string; at: Date },
) {
  const now = repo.clock.now(),
    competitions = repo.collection('competitions'),
    members = repo.collection('competition_members');
  if (!c.rewardPolicy || c.rewardSettlement?.phase === 'complete') return c;
  const save = async () => {
    await competitions.replaceOne({ _id: c._id }, c, { session });
    return c;
  };
  if (!c.rewardSettlement) {
    if (!force && now < c.startsAt) return c;
    const registered = await members.countDocuments(
      {
        competitionId: c._id,
        $or: [
          { status: 'accepted' },
          ...(c.mode === 'high-stakes'
            ? [
                {
                  status: 'withdrawn' as const,
                  withdrawnAt: { $gte: c.startsAt },
                  acceptedAt: { $ne: null },
                },
              ]
            : []),
        ],
      },
      { session },
    );
    if (!force && registered < 2)
      force = { state: 'cancelled', reason: 'insufficient-at-start', at: c.startsAt };
    if (!force) {
      c.state = 'active';
      if (!c.startedNotificationsDone) {
        const batch = await members
          .find(
            {
              competitionId: c._id,
              status: 'accepted',
              ...(c.startedCursor ? { _id: { $gt: c.startedCursor } } : {}),
            },
            { session },
          )
          .sort({ _id: 1 })
          .limit(50)
          .toArray();
        for (const m of batch)
          await notices.emit(
            session,
            m.userId,
            c.creator,
            'competition-started',
            c._id,
            c.version,
            'Competition started',
          );
        c.startedCursor = batch.at(-1)?._id ?? c.startedCursor;
        c.startedNotificationsDone = batch.length < 50;
      }
      const first = await members.findOne(
        {
          competitionId: c._id,
          targetAchievedAt: { $type: 'date' },
          $or: [
            { status: 'accepted' },
            ...(c.mode === 'high-stakes'
              ? [{ status: 'withdrawn' as const, withdrawnAt: { $gte: c.startsAt } }]
              : []),
          ],
        },
        { session, sort: { targetAchievedAt: 1, _id: 1 } },
      );
      if (
        c.type === 'race' &&
        first?.targetAchievedAt &&
        now > first.targetAchievedAt &&
        (!c.lastEvidenceAt || now > c.lastEvidenceAt)
      )
        force = { state: 'completed', reason: 'target-reached', at: first.targetAchievedAt };
      else if (now >= c.endsAt)
        force = {
          state: 'completed',
          reason: c.type === 'race' ? 'deadline-without-target' : 'deadline',
          at: c.endsAt,
        };
    }
    if (!force) return save();
    c.state = force.state;
    c.reason = force.reason;
    c.completedAt = force.at;
    c.winners = [];
    c.updatedAt = now;
    c.rewardSettlement = {
      phase: 'scores',
      cursor: '',
      cutoff: force.at,
      inclusive: force.reason === 'target-reached',
    };
  }
  const settlement = c.rewardSettlement;
  if (settlement.phase === 'scores') {
    const batch = await members
      .find(
        { competitionId: c._id, ...(settlement.cursor ? { _id: { $gt: settlement.cursor } } : {}) },
        { session },
      )
      .sort({ _id: 1 })
      .limit(50)
      .toArray();
    const values = await scores(
      c,
      settlement.cutoff,
      settlement.inclusive,
      session,
      batch.map((m) => m.userId),
    );
    for (const m of batch) {
      const eligible = c.state === 'completed' && registeredMember(c, m),
        score = Math.max(0, values.get(m.userId) ?? 0);
      await members.updateOne(
        { _id: m._id },
        {
          $set: {
            rewardRegistered: eligible,
            rewardQualified: eligible && score >= c.rewardPolicy.minimum,
            final: { score, rank: null, winner: false, eligible },
          },
        },
        { session },
      );
    }
    settlement.cursor = batch.at(-1)?._id ?? settlement.cursor;
    if (batch.length === 50) return save();
    const [stats] = await members
      .aggregate<{ n: number; qualified: number; min: number; max: number }>(
        [
          { $match: { competitionId: c._id, 'final.eligible': true } },
          {
            $group: {
              _id: null,
              n: { $sum: 1 },
              qualified: { $sum: { $cond: ['$rewardQualified', 1, 0] } },
              min: { $min: '$final.score' },
              max: { $max: '$final.score' },
            },
          },
        ],
        { session },
      )
      .toArray();
    Object.assign(settlement, {
      phase: 'payouts',
      cursor: '',
      registered: stats?.n ?? 0,
      qualified: stats?.qualified ?? 0,
      min: stats?.min ?? 0,
      max: stats?.max ?? 0,
    });
    settlement.lastCount = await members.countDocuments(
      { competitionId: c._id, 'final.eligible': true, 'final.score': settlement.min },
      { session },
    );
    settlement.valid =
      c.state === 'completed' &&
      (settlement.registered ?? 0) >= (c.mode === 'high-stakes' ? 4 : 2) &&
      (settlement.qualified ?? 0) >= 2 &&
      settlement.min !== settlement.max &&
      (c.type !== 'race' || c.reason === 'target-reached');
    settlement.voidReason = settlement.valid
      ? undefined
      : c.state === 'cancelled'
        ? 'cancelled'
        : settlement.min === settlement.max
          ? 'all-participant-tie'
          : (settlement.registered ?? 0) < (c.mode === 'high-stakes' ? 4 : 2)
            ? 'insufficient-participation'
            : (settlement.qualified ?? 0) < 2
              ? 'insufficient-performance'
              : 'no-target-winner';
    const winnerQuery = {
      competitionId: c._id,
      'final.eligible': true,
      ...(c.type === 'race'
        ? { targetAchievedAt: settlement.cutoff }
        : { 'final.score': settlement.max }),
    };
    c.winnerCount =
      c.state === 'completed' &&
      (c.type === 'race' ? c.reason === 'target-reached' : (settlement.max ?? 0) > 0)
        ? await members.countDocuments(winnerQuery, { session })
        : 0;
    c.winners = c.winnerCount
      ? (
          await members
            .find(winnerQuery, { session, projection: { userId: 1 } })
            .sort({ _id: 1 })
            .limit(50)
            .toArray()
        ).map((m) => m.userId)
      : [];
    await save();
  }
  const batch = await members
    .aggregate<CompetitionMember & { rewardRank: number; tieSize: number }>(
      [
        { $match: { competitionId: c._id } },
        { $set: { rankingScore: { $cond: ['$final.eligible', '$final.score', -1] } } },
        {
          $setWindowFields: { sortBy: { rankingScore: -1 }, output: { rewardRank: { $rank: {} } } },
        },
        {
          $setWindowFields: {
            partitionBy: '$rankingScore',
            output: { tieSize: { $count: {}, window: { documents: ['unbounded', 'unbounded'] } } },
          },
        },
        ...(settlement.cursor ? [{ $match: { _id: { $gt: settlement.cursor } } }] : []),
        { $sort: { _id: 1 } },
        { $limit: 50 },
        { $unset: 'rankingScore' },
      ],
      { session },
    )
    .toArray();
  for (const m of batch) {
    const penalty =
      !!settlement.valid &&
      !!c.rewardPolicy.lastPlacePenalty &&
      m.final!.eligible &&
      m.final!.score === settlement.min &&
      settlement.lastCount === 1;
    const amount =
      settlement.valid && m.rewardQualified && !penalty
        ? tiedReward(c.rewardPolicy.allocations, m.rewardRank, m.tieSize)
        : 0;
    let paid = { freezesForfeited: 0, xpDeducted: 0, pendingXp: 0 };
    if (amount || penalty) {
      const workspaceId = await repo.workspace(m.userId, session);
      if (workspaceId !== m.workspaceId) throw Error('Settlement workspace changed');
      const owner = { workspaceId, userId: m.userId };
      const protection = await reconcileRewardOwner(
        repo.connection,
        session,
        owner,
        now,
        timezone,
        repo.notificationDelivery,
      );
      if (protection.pending) return save();
      if (penalty)
        paid = await createCompetitionPenalty(repo.connection, session, owner, c._id, c.title, now);
      else {
        await grantFreezes(
          repo.connection,
          session,
          owner,
          'competition:' + c._id,
          c.title,
          amount,
          now,
          c.rewardPolicy.version,
        );
        await settlePenaltyDebts(repo.connection, session, owner, now);
      }
    }
    const winner =
      c.state === 'completed' &&
      m.final!.eligible &&
      (c.type === 'race'
        ? c.reason === 'target-reached' &&
          m.targetAchievedAt?.getTime() === settlement.cutoff.getTime()
        : m.final!.score === (settlement.max ?? 0) && (settlement.max ?? 0) > 0);
    await members.updateOne(
      { _id: m._id },
      {
        $set: {
          'final.rank': m.final!.eligible ? m.rewardRank : null,
          'final.winner': winner,
          rewardResult: {
            freezesEarned: amount,
            ...paid,
            policyVersion: c.rewardPolicy.version,
            at: now,
          },
        },
      },
      { session },
    );
    if (m.acceptedAt || m.userId === c.creator)
      await notices.emit(
        session,
        m.userId,
        c.creator,
        'competition-completed',
        c._id,
        c.version,
        c.state === 'cancelled' ? 'Competition cancelled' : 'Competition completed',
      );
  }
  settlement.cursor = batch.at(-1)?._id ?? settlement.cursor;
  if (batch.length < 50) settlement.phase = 'complete';
  return save();
}
