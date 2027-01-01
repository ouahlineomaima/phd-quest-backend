import { Types } from 'mongoose';
import type { Connection, ClientSession } from 'mongoose';
import { requireResearchTransaction } from '../../../../database/research-scope';
import { insertResearchNotice } from '../../../notifications/business/services/research-notifications';

/** Internal scope, resolved from authenticated research or registered personal-workspace ownership. */
export interface RewardOwner {
  workspaceId: string;
  userId: string;
}
export interface RewardAccount extends RewardOwner {
  challengeId: string;
  sourceId: string;
  kind: 'reward-account';
  balance: number;
  version: number;
  firstGrantAt: Date;
  cursor?: string;
  xpDeducted?: number;
  peakEarnedXp?: number;
}
export interface Penalty extends RewardOwner {
  challengeId: string;
  sourceId: string;
  kind: 'penalty';
  title: string;
  at: Date;
  remainingXp: number;
  paidXp: number;
  paidFreeze: number;
}
export const rewardOwner = (owner: RewardOwner) => ({
  workspaceId: owner.workspaceId,
  userId: owner.userId,
});
export const rewardAccountKey = (owner: RewardOwner) => ({
  ...rewardOwner(owner),
  challengeId: 'inventory',
  sourceId: 'streak_freeze',
});
export function assertRewardOwner(owner: RewardOwner, session: ClientSession) {
  requireResearchTransaction(session);
  if (!Types.ObjectId.isValid(owner.workspaceId) || !Types.ObjectId.isValid(owner.userId))
    throw Error('Invalid internal reward owner');
}
export async function grossEarnedXp(
  connection: Connection,
  session: ClientSession,
  owner: RewardOwner,
) {
  assertRewardOwner(owner, session);
  const [r] = await connection
    .collection('xp_transactions')
    .aggregate<{ total: number }>(
      [
        {
          $match: {
            workspaceId: new Types.ObjectId(owner.workspaceId),
            userId: new Types.ObjectId(owner.userId),
            sourceType: 'task_completion',
            amount: { $gt: 0 },
          },
        },
        { $group: { _id: null, total: { $sum: '$amount' } } },
      ],
      { session },
    )
    .toArray();
  return r?.total ?? 0;
}
export async function fenceRewardAccount(
  connection: Connection,
  session: ClientSession,
  owner: RewardOwner,
  at: Date,
) {
  assertRewardOwner(owner, session);
  await connection.collection<RewardAccount>('personal_challenge_credits').updateOne(
    rewardAccountKey(owner),
    {
      $setOnInsert: {
        ...rewardAccountKey(owner),
        kind: 'reward-account',
        balance: 0,
        firstGrantAt: at,
        xpDeducted: 0,
        peakEarnedXp: 0,
      },
      $inc: { version: 1 },
    },
    { session, upsert: true },
  );
  return (await connection
    .collection<RewardAccount>('personal_challenge_credits')
    .findOne(rewardAccountKey(owner), { session }))!;
}
export async function grantFreezes(
  connection: Connection,
  session: ClientSession,
  owner: RewardOwner,
  source: string,
  title: string,
  amount: number,
  at: Date,
  policyVersion: string,
) {
  if (!Number.isInteger(amount) || amount < 0 || amount > 6)
    throw Error('Invalid reward allocation');
  if (!amount) return 0;
  await fenceRewardAccount(connection, session, owner, at);
  const credits = connection.collection('personal_challenge_credits');
  const inserted = await credits.updateOne(
    { ...rewardOwner(owner), challengeId: source, sourceId: 'grant:streak_freeze' },
    {
      $setOnInsert: {
        ...rewardOwner(owner),
        challengeId: source,
        sourceId: 'grant:streak_freeze',
        kind: 'reward-grant',
        rewardType: 'streak_freeze',
        amount,
        remaining: amount,
        at,
        title,
        policyVersion,
      },
    },
    { session, upsert: true },
  );
  if (inserted.upsertedCount)
    await connection
      .collection<RewardAccount>('personal_challenge_credits')
      .updateOne(rewardAccountKey(owner), { $inc: { balance: amount } }, { session });
  return inserted.upsertedCount ? amount : 0;
}
export async function settlePenaltyDebts(
  connection: Connection,
  session: ClientSession,
  owner: RewardOwner,
  at: Date,
) {
  assertRewardOwner(owner, session);
  const credits = connection.collection('personal_challenge_credits');
  const pending = await connection
    .collection<Penalty>('personal_challenge_credits')
    .find({ ...rewardOwner(owner), kind: 'penalty', remainingXp: { $gt: 0 } }, { session })
    .sort({ at: 1, _id: 1 })
    .limit(50)
    .toArray();
  if (!pending.length) return;
  const previous = await connection
    .collection<RewardAccount>('personal_challenge_credits')
    .findOne(rewardAccountKey(owner), { session });
  const gross = await grossEarnedXp(connection, session, owner);
  if (
    Math.max(0, gross - (previous?.xpDeducted ?? 0)) === 0 &&
    (!previous?.balance || pending[0].paidXp > 0)
  )
    return;
  const account = await fenceRewardAccount(connection, session, owner, at);
  let deducted = account.xpDeducted ?? 0,
    available = Math.max(0, gross - deducted);
  for (const p of pending) {
    if (p.paidXp === 0 && p.remainingXp === 100 && account.balance > 0) {
      const grant = await credits.findOne(
        { ...rewardOwner(owner), kind: 'reward-grant', remaining: { $gt: 0 } },
        { session, sort: { at: 1, _id: 1 } },
      );
      if (!grant) throw Error('Reward inventory integrity failure');
      await credits.updateOne(
        { _id: grant._id, remaining: { $gt: 0 } },
        { $inc: { remaining: -1 } },
        { session },
      );
      account.balance--;
      p.paidFreeze = 1;
      p.remainingXp = 0;
      await credits.insertOne(
        {
          ...rewardOwner(owner),
          challengeId: p.challengeId,
          sourceId: 'forfeit:streak_freeze',
          kind: 'freeze-forfeiture',
          rewardType: 'streak_freeze',
          amount: -1,
          at,
          title: p.title,
          sourceGrant: grant.challengeId,
        },
        { session },
      );
    } else if (available > 0) {
      const amount = Math.min(available, p.remainingXp);
      await credits.insertOne(
        {
          ...rewardOwner(owner),
          challengeId: p.challengeId,
          sourceId: 'xp:' + p.paidXp,
          kind: 'xp-deduction',
          rewardType: 'xp',
          amount: -amount,
          at,
          title: p.title,
        },
        { session },
      );
      p.paidXp += amount;
      p.remainingXp -= amount;
      available -= amount;
      deducted += amount;
    }
    await credits.updateOne(
      { ...rewardOwner(owner), challengeId: p.challengeId, sourceId: p.sourceId },
      { $set: { paidXp: p.paidXp, remainingXp: p.remainingXp, paidFreeze: p.paidFreeze } },
      { session },
    );
    if (p.remainingXp > 0) break;
  }
  await connection
    .collection<RewardAccount>('personal_challenge_credits')
    .updateOne(
      rewardAccountKey(owner),
      { $set: { balance: account.balance, xpDeducted: deducted }, $max: { peakEarnedXp: gross } },
      { session },
    );
}
export async function createCompetitionPenalty(
  connection: Connection,
  session: ClientSession,
  owner: RewardOwner,
  competitionId: string,
  title: string,
  at: Date,
) {
  await fenceRewardAccount(connection, session, owner, at);
  const source = 'competition:' + competitionId,
    credits = connection.collection<Penalty>('personal_challenge_credits');
  const inserted = await credits.updateOne(
    { ...rewardOwner(owner), challengeId: source, sourceId: 'penalty' },
    {
      $setOnInsert: {
        ...rewardOwner(owner),
        challengeId: source,
        sourceId: 'penalty',
        kind: 'penalty',
        title,
        at,
        remainingXp: 100,
        paidXp: 0,
        paidFreeze: 0,
      },
    },
    { session, upsert: true },
  );
  await settlePenaltyDebts(connection, session, owner, at);
  const result = (await credits.findOne(
    { ...rewardOwner(owner), challengeId: source, sourceId: 'penalty' },
    { session },
  ))!;
  if (inserted.upsertedCount) {
    const key = 'competition-penalty:' + competitionId;
    await insertResearchNotice(
      connection,
      session,
      owner,
      {
        key,
        category: 'milestones',
        title: 'High Stakes result',
        description: result.paidFreeze
          ? '1 Streak Freeze forfeited.'
          : `${result.paidXp} XP deducted${result.remainingXp ? `; ${result.remainingXp} XP pending` : ''}.`,
        route: '/app/challenges?tab=rewards',
      },
      at,
    );
    await connection
      .collection('notifications')
      .updateOne(
        { recipient: owner.userId, workspaceId: owner.workspaceId, sourceKey: key },
        { $set: { type: 'competition-penalty' } },
        { session },
      );
  }
  return {
    freezesForfeited: result.paidFreeze,
    xpDeducted: result.paidXp,
    pendingXp: result.remainingXp,
  };
}
export async function accountingSummary(
  connection: Connection,
  session: ClientSession,
  owner: RewardOwner,
  gross: number,
) {
  assertRewardOwner(owner, session);
  const accounts = connection.collection<RewardAccount>('personal_challenge_credits');
  const account = await accounts.findOne(rewardAccountKey(owner), { session });
  if (account && gross > (account.peakEarnedXp ?? 0))
    await accounts.updateOne(
      rewardAccountKey(owner),
      { $max: { peakEarnedXp: gross } },
      { session },
    );
  const [debt] = await connection
    .collection<Penalty>('personal_challenge_credits')
    .aggregate<{ pending: number }>(
      [
        { $match: { ...rewardOwner(owner), kind: 'penalty', remainingXp: { $gt: 0 } } },
        { $group: { _id: null, pending: { $sum: '$remainingXp' } } },
      ],
      { session },
    )
    .toArray();
  return {
    earnedXp: gross,
    xpDeductions: account?.xpDeducted ?? 0,
    totalXp: Math.max(0, gross - (account?.xpDeducted ?? 0)),
    progressionXp: Math.max(gross, account?.peakEarnedXp ?? 0),
    pendingPenaltyXp: debt?.pending ?? 0,
  };
}
