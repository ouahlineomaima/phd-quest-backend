import { Types } from 'mongoose';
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
import { dayBoundaries, nextDate } from '../../../activity/business/services/activity-calendar';
import { insertResearchNotice } from '../../../notifications/business/services/research-notifications';

const owner = (c: RewardOwner) => ({ workspaceId: c.workspaceId, userId: c.userId });
const accountKey = (c: RewardOwner) => ({
  ...owner(c),
  challengeId: 'inventory',
  sourceId: 'streak_freeze',
});
const priorDate = (date: string) =>
  new Date(Date.parse(date + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10);
const dateAt = (at: Date, timezone: string) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at);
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
interface Grant {
  workspaceId: string;
  userId: string;
  challengeId: string;
  sourceId: string;
  kind: 'reward-grant';
  rewardType: 'streak_freeze';
  amount: number;
  remaining: number;
  at: Date;
  title: string;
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
) {
  assertRewardOwner(context, session);
  requireResearchTransaction(session);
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
  const controls = connection.collection('personal_challenge_credits'),
    accounts = connection.collection<Account>('personal_challenge_credits');
  const account = await accounts.findOne(accountKey(context), { session });
  if (!account) return { balance: 0, pending: false };
  const today = dateAt(at, timezone),
    yesterday = priorDate(today);
  let cursor = account.cursor ?? priorDate(dateAt(account.firstGrantAt, timezone));
  if (cursor >= yesterday) return { balance: account.balance, pending: false };
  if (account.balance === 0) {
    await accounts.updateOne(
      accountKey(context),
      { $set: { cursor: yesterday }, $inc: { version: 1 } },
      { session },
    );
    return { balance: 0, pending: false };
  }
  // Shared account fence serializes grants and consumption across requests/tabs/restarts.
  await accounts.updateOne(accountKey(context), { $inc: { version: 1 } }, { session });
  const prior = await connection
    .collection<{ date: string }>('daily_activity')
    .findOne(rewardActivity(context, { date: { $lte: cursor }, taskCompletionCount: { $gt: 0 } }), {
      session,
      sort: { date: -1 },
      projection: { date: 1 },
    });
  const gap = prior ? Math.round((Date.parse(cursor) - Date.parse(prior.date)) / 86400000) : 0;
  let alive =
    !!prior &&
    (gap === 0 ||
      (await controls.countDocuments(
        { ...owner(context), kind: 'freeze-consumption', date: { $gt: prior.date, $lte: cursor } },
        { session },
      )) === gap);
  const first = nextDate(cursor),
    last = new Date(Math.min(Date.parse(yesterday), Date.parse(first) + 365 * 86400000))
      .toISOString()
      .slice(0, 10);
  const dates: string[] = [];
  for (let date = first; date <= last; date = nextDate(date)) dates.push(date);
  const activeRows = await connection
    .collection('daily_activity')
    .find(
      rewardActivity(context, {
        date: { $gte: first, $lte: last },
        taskCompletionCount: { $gt: 0 },
      }),
      { session, projection: { date: 1 } },
    )
    .limit(366)
    .toArray();
  const active = new Set(activeRows.map((r) => r.date as string));
  const grants = await connection
    .collection<Grant>('personal_challenge_credits')
    .find({ ...owner(context), kind: 'reward-grant', remaining: { $gt: 0 } }, { session })
    .sort({ at: 1, _id: 1 })
    .limit(366)
    .toArray();
  const boundaries = dayBoundaries(dates, timezone),
    spent = new Map<string, number>(),
    consumed: { date: string; grant: Grant }[] = [];
  for (let i = 0; i < dates.length; i++) {
    const date = dates[i];
    if (active.has(date)) alive = true;
    else if (alive) {
      const grant = grants.find((g) => g.remaining > 0 && g.at < boundaries[i + 1]);
      if (grant) {
        grant.remaining--;
        account.balance--;
        spent.set(grant.challengeId, (spent.get(grant.challengeId) ?? 0) + 1);
        consumed.push({ date, grant });
      } else alive = false;
    }
    cursor = date;
  }
  if (consumed.length) {
    await controls.insertMany(
      consumed.map(({ date, grant }) => ({
        ...owner(context),
        kind: 'freeze-consumption',
        rewardType: 'streak_freeze',
        challengeId: 'streak:daily',
        sourceId: date,
        date,
        amount: -1,
        at,
        sourceGrant: grant.challengeId,
        timezone,
      })),
      { session },
    );
    await controls.bulkWrite(
      [...spent].map(([id, amount]) => ({
        updateOne: {
          filter: { ...owner(context), challengeId: id, sourceId: 'grant:streak_freeze' },
          update: { $inc: { remaining: -amount } },
        },
      })),
      { session },
    );
    const key = 'freeze-consumed:' + consumed.at(-1)!.date;
    await insertResearchNotice(
      connection,
      session,
      context,
      {
        key,
        category: 'milestones',
        title: 'Streak protected',
        description: `${consumed.length} Streak ${consumed.length === 1 ? 'Freeze was' : 'Freezes were'} used to protect your streak.`,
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
  // Once inventory is empty, no unprocessed past day can become protectable later.
  if (account.balance === 0) cursor = yesterday;
  await accounts.updateOne(
    accountKey(context),
    { $set: { balance: account.balance, cursor } },
    { session },
  );
  return { balance: account.balance, pending: cursor < yesterday };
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

function rewardActivity(context: RewardOwner, query: Record<string, unknown>) {
  return {
    $and: [
      {
        workspaceId: new Types.ObjectId(context.workspaceId),
        userId: new Types.ObjectId(context.userId),
      },
      query,
    ],
  };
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
) {
  assertRewardOwner(context, session);
  const result = await reconcileProtection(connection, session, context, at, timezone);
  await settlePenaltyDebts(connection, session, context, at);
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
) {
  requireResearchScope(context);
  return reconcileRewardOwner(connection, session, context, at, timezone);
}
