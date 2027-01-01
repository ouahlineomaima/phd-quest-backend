import type { ClientSession, Connection } from 'mongoose';
import { grantFreezes, settlePenaltyDebts, assertRewardOwner } from './reward-accounting';
import type { RewardOwner } from './reward-accounting';
import {
  requireResearchScope,
  requireResearchTransaction,
} from '../../../../database/research-scope';
import type { ResearchContext } from '../../../../database/research-scope';
import type { PersonalChallenge } from '../../persistence/interfaces/challenge.interface';
import { challengeEligibility } from './challenge-policy';
import { reconcilePersonalStreak } from '../../../daily-activity/business/services/personal-streak';
import { insertResearchNotice } from '../../../notifications/business/services/research-notifications';

const owner = (c: RewardOwner) => ({ workspaceId: c.workspaceId, userId: c.userId });
const accountKey = (c: RewardOwner) => ({
  ...owner(c),
  challengeId: 'inventory',
  sourceId: 'streak_freeze',
});
interface Account {
  workspaceId: string;
  userId: string;
  challengeId: string;
  sourceId: string;
  kind: 'reward-account';
  balance: number;
  version: number;
  firstGrantAt: Date;
  cursor?: string;
}
/** Grant availability is issuance time, including deferred receipts: never backdate inventory. */
async function issueChallengeRewardOwner(
  connection: Connection,
  session: ClientSession,
  context: RewardOwner,
  row: PersonalChallenge,
  at: Date,
) {
  assertRewardOwner(context, session);
  requireResearchTransaction(session);
  const evidence = row.completionEvidence,
    eligible = challengeEligibility(row.metric, row.target);
  if (
    row.restored ||
    row.metric === 'manual' ||
    row.status !== 'completed' ||
    !row.completedAt ||
    row.completedAt > at ||
    !evidence ||
    !eligible.prospectiveFreezes ||
    row.policyVersion !== eligible.policyVersion ||
    evidence.policyVersion !== row.policyVersion ||
    evidence.progress !== row.target ||
    evidence.target !== row.target ||
    evidence.prospectiveFreezes !== eligible.prospectiveFreezes ||
    row.prospectiveFreezes !== eligible.prospectiveFreezes ||
    row.tier !== eligible.tier
  )
    return 0;
  const reservation = await connection
    .collection<{ completionEvidence?: PersonalChallenge['completionEvidence'] }>(
      'personal_challenge_credits',
    )
    .findOne(
      {
        ...owner(context),
        challengeId: row._id,
        kind: 'reservation',
        sourceId: 'reservation',
        policyVersion: row.policyVersion,
        prospectiveFreezes: row.prospectiveFreezes,
      },
      { session },
    );
  if (
    !reservation ||
    !reservation.completionEvidence ||
    reservation.completionEvidence.target !== evidence.target ||
    reservation.completionEvidence.progress !== evidence.progress ||
    reservation.completionEvidence.evidenceCount !== evidence.evidenceCount ||
    reservation.completionEvidence.evidenceDigest !== evidence.evidenceDigest
  )
    return 0;
  await grantFreezes(
    connection,
    session,
    context,
    row._id,
    row.title,
    eligible.prospectiveFreezes,
    at,
    row.policyVersion,
  );
  await connection
    .collection<PersonalChallenge>('personal_challenges')
    .updateOne(
      { ...owner(context), _id: row._id },
      { $set: { 'completionEvidence.distribution': 'issued' } },
      { session },
    );
  row.completionEvidence!.distribution = 'issued';
  return eligible.prospectiveFreezes;
}

/** Lazy, transactional due-work; at most 366 dates and 50 deferred receipts per invocation. */
async function reconcileProtection(
  connection: Connection,
  session: ClientSession,
  context: RewardOwner,
  at: Date,
  timezone: string,
  delivery = { pushEnabled: false, emailEnabled: false },
) {
  const deferred = await connection
    .collection<PersonalChallenge>('personal_challenges')
    .find(
      {
        ...owner(context),
        status: 'completed',
        restored: false,
        'completionEvidence.distribution': 'deferred',
        prospectiveFreezes: { $gt: 0 },
      },
      { session },
    )
    .sort({ completedAt: 1, _id: 1 })
    .limit(50)
    .toArray();
  for (const row of deferred)
    await issueChallengeRewardOwner(connection, session, context, row, at);
  const state = await reconcilePersonalStreak(connection, session, context, at, timezone);
  for (const weeks of state.weeklyMilestones)
    await insertResearchNotice(
      connection,
      session,
      context,
      {
        key: 'streak:weekly:' + weeks,
        category: 'milestones',
        title: weeks + '-week research streak',
        description: 'Your consistent research activity is worth celebrating.',
        route: '/app/activity',
      },
      at,
      delivery.pushEnabled,
      delivery.emailEnabled,
    );
  if (state.usedFreezes.length) {
    const key = 'freeze-consumed:' + state.unit + ':' + state.usedFreezes.at(-1);
    await insertResearchNotice(
      connection,
      session,
      context,
      {
        key,
        category: 'milestones',
        title: 'Streak protected',
        description:
          state.usedFreezes.length +
          ' Streak ' +
          (state.usedFreezes.length === 1 ? 'Freeze was' : 'Freezes were') +
          ' used to protect your streak.',
        route: '/app/challenges?tab=rewards',
      },
      at,
    );
    await connection
      .collection('notifications')
      .updateOne(
        { workspaceId: context.workspaceId, recipient: context.userId, sourceKey: key },
        { $set: { type: 'streak-protected' } },
        { session },
      );
  }
  const account = await connection
    .collection<Account>('personal_challenge_credits')
    .findOne(accountKey(context), { session });
  return { balance: account?.balance ?? 0, pending: state.reconciliationPending, streak: state };
}

export async function protectedDates(
  connection: Connection,
  session: ClientSession | undefined,
  context: ResearchContext,
  from?: string,
  to?: string,
) {
  requireResearchScope(context);
  const rows = await connection
    .collection('personal_challenge_credits')
    .find(
      {
        ...owner(context),
        kind: 'freeze-consumption',
        ...(from && to ? { date: { $gte: from, $lte: to } } : {}),
      },
      { session, projection: { date: 1, _id: 0 } },
    )
    .sort({ date: 1 })
    .toArray();
  return rows.map((r) => r.date as string);
}

export async function issueChallengeReward(
  connection: Connection,
  session: ClientSession,
  context: ResearchContext,
  row: PersonalChallenge,
  at: Date,
) {
  requireResearchScope(context);
  return issueChallengeRewardOwner(connection, session, context, row, at);
}
export async function reconcileRewardOwner(
  connection: Connection,
  session: ClientSession,
  context: RewardOwner,
  at: Date,
  timezone: string,
  delivery = { pushEnabled: false, emailEnabled: false },
) {
  assertRewardOwner(context, session);
  const result = await reconcileProtection(connection, session, context, at, timezone, delivery);
  if (!result.pending) await settlePenaltyDebts(connection, session, context, at);
  const account = await connection
    .collection<Account>('personal_challenge_credits')
    .findOne(accountKey(context), { session });
  return { ...result, balance: account?.balance ?? 0 };
}
export async function reconcileRewards(
  connection: Connection,
  session: ClientSession,
  context: ResearchContext,
  at: Date,
  timezone: string,
  delivery = { pushEnabled: false, emailEnabled: false },
) {
  requireResearchScope(context);
  return reconcileRewardOwner(connection, session, context, at, timezone, delivery);
}
