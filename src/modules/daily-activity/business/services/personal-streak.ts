import { Types } from 'mongoose';
import { WEEKLY_STREAK_MILESTONES } from '../../../notifications/business/services/notification-policy';
import type { Connection, ClientSession } from 'mongoose';
import type {
  RewardOwner,
  RewardAccount,
} from '../../../challenges/business/services/reward-accounting';
import {
  assertRewardOwner,
  fenceRewardAccount,
  rewardAccountKey,
} from '../../../challenges/business/services/reward-accounting';
import type {
  ResearchPreferences,
  PersonalStreakState,
} from '../../persistence/interfaces/streak-policy.interface';
import { dayBoundaries } from '../../../activity/business/services/activity-calendar';
export const plusDays = (d: string, n: number) =>
  new Date(Date.parse(d + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
export const weekStart = (d: string) => plusDays(d, -new Date(d + 'T12:00:00Z').getUTCDay());
export const nextSunday = (d: string) => plusDays(weekStart(d), 7);
export const localDay = (at: Date, timezone: string) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at);
const scope = (o: RewardOwner) => ({ workspaceId: o.workspaceId, userId: o.userId });
const key = (o: RewardOwner) => ({
  ...scope(o),
  challengeId: 'streak' as const,
  sourceId: 'state' as const,
});
export const preferenceKey = (o: RewardOwner) => ({
  ...scope(o),
  challengeId: 'preferences' as const,
  sourceId: 'research' as const,
});
const activeFilter = (o: RewardOwner) => ({
  workspaceId: new Types.ObjectId(o.workspaceId),
  userId: new Types.ObjectId(o.userId),
  taskCompletionCount: { $gt: 0 },
});
export async function researchPreferences(c: Connection, o: RewardOwner, s?: ClientSession) {
  return await c
    .collection<ResearchPreferences>('personal_challenge_credits')
    .findOne(preferenceKey(o), { session: s });
}
export async function weeklyCapacity(c: Connection, o: RewardOwner, s?: ClientSession) {
  return (await researchPreferences(c, o, s))?.weeklyCapacityMinutes ?? 360;
}
export async function personalStreakView(
  c: Connection,
  o: RewardOwner,
  at: Date,
  tz: string,
  s?: ClientSession,
  state?: PersonalStreakState | null,
) {
  const today = localDay(at, tz),
    start = weekStart(today);
  const current =
    state ??
    (await c
      .collection<PersonalStreakState>('personal_challenge_credits')
      .findOne(key(o), { session: s }));
  const days = await c
    .collection<{ date: string }>('daily_activity')
    .find(
      { ...activeFilter(o), date: { $gte: start, $lte: today } },
      { session: s, projection: { date: 1 } },
    )
    .limit(7)
    .toArray();
  const mode = current?.policy.mode ?? 'daily',
    rest = current?.policy.restDays ?? 0,
    ongoing = days.some((d) => d.date === today);
  const next = current ? plusDays(current.cursor, 1) : today;
  const closedDays = Math.max(0, Math.round((Date.parse(today) - Date.parse(start)) / 86400000));
  const closedActiveDays = days.filter((d) => d.date < today).length;
  const pending =
    !!current && (mode === 'daily' ? next < today : plusDays(weekStart(next), 6) < today);
  return {
    mode,
    activeToday: ongoing,
    unit: mode === 'weekly' ? ('weeks' as const) : ('days' as const),
    currentStreak: (current?.current ?? 0) + (mode === 'daily' && ongoing && !pending ? 1 : 0),
    longestStreak: Math.max(
      current?.longest ?? 0,
      (current?.current ?? 0) + (mode === 'daily' && ongoing && !pending ? 1 : 0),
    ),
    restDays: rest,
    remainingRestDays:
      mode === 'daily'
        ? Math.max(0, rest - (current?.restWeek === start ? current.restUsed : 0))
        : Math.max(0, rest - Math.max(0, closedDays - closedActiveDays)),
    currentWeek: {
      from: start,
      to: plusDays(start, 6),
      activeDays: days.length,
      requiredDays: 7 - rest,
    },
    reconciliationPending: pending,
    segmentId: current?.segmentId ?? 'legacy',
    policy: current?.policy ?? {
      mode: 'daily',
      restDays: 0,
      effectiveFrom: 'legacy',
      id: 'legacy',
    },
  };
}
/** At most 366 closed dates / 52 complete weeks; one shared inventory fence, no background timer. */
export async function reconcilePersonalStreak(
  c: Connection,
  s: ClientSession,
  o: RewardOwner,
  at: Date,
  tz: string,
) {
  assertRewardOwner(o, s);
  o = scope(o);
  const controls = c.collection('personal_challenge_credits'),
    states = c.collection<PersonalStreakState>('personal_challenge_credits'),
    today = localDay(at, tz),
    yesterday = plusDays(today, -1);
  let state: PersonalStreakState | null = await states.findOne(key(o), { session: s });
  const prefs = await researchPreferences(c, o, s);
  if (
    state &&
    state.policy.id === 'legacy' &&
    state.current === 0 &&
    !prefs?.pending &&
    !(await controls.findOne(
      { ...scope(o), kind: 'streak-period' },
      { session: s, projection: { _id: 1 } },
    ))
  ) {
    const earlier = await c
      .collection<{ date: string }>('daily_activity')
      .findOne(
        { ...activeFilter(o), date: { $lte: state.cursor } },
        { session: s, sort: { date: 1 }, projection: { date: 1 } },
      );
    if (earlier) state.cursor = plusDays(earlier.date, -1);
  }
  if (state && !state.weeklyMilestonesInitialized) {
    await fenceRewardAccount(c, s, o, at);
    const archived = await controls
      .aggregate<{ longest: number }>(
        [
          { $match: { ...scope(o), kind: 'streak-segment', 'policy.mode': 'weekly' } },
          { $group: { _id: null, longest: { $max: '$longest' } } },
        ],
        { session: s },
      )
      .next();
    const previousBest = Math.max(
      state.policy.mode === 'weekly' ? state.longest : 0,
      archived?.longest ?? 0,
    );
    for (const threshold of WEEKLY_STREAK_MILESTONES)
      if (previousBest >= threshold)
        await controls.updateOne(
          { ...scope(o), challengeId: 'streak:milestone:weekly', sourceId: String(threshold) },
          {
            $setOnInsert: {
              ...scope(o),
              challengeId: 'streak:milestone:weekly',
              sourceId: String(threshold),
              kind: 'streak-milestone',
              mode: 'weekly',
              threshold,
              at,
              suppressed: true,
            },
          },
          { session: s, upsert: true },
        );
    state.weeklyMilestonesInitialized = true;
    await states.replaceOne(key(o), state, { session: s });
  }
  if (state) {
    const next = plusDays(state.cursor, 1),
      due = prefs?.pending && prefs.pending.effectiveFrom <= today;
    if (
      !due &&
      (state.policy.mode === 'daily' ? next >= today : plusDays(weekStart(next), 6) >= today)
    )
      return {
        ...(await personalStreakView(c, o, at, tz, s, state)),
        usedFreezes: [] as string[],
        weeklyMilestones: [] as number[],
      };
  }
  const oldAccount = await c
    .collection<RewardAccount>('personal_challenge_credits')
    .findOne(rewardAccountKey(o), { session: s });
  const account = await fenceRewardAccount(c, s, o, at);
  if (!state) {
    const first = await c
      .collection<{ date: string }>('daily_activity')
      .findOne(
        { ...activeFilter(o), date: { $lte: today } },
        { session: s, sort: { date: 1 }, projection: { date: 1 } },
      );
    state = {
      ...scope(o),
      challengeId: 'streak',
      sourceId: 'state',
      kind: 'streak-state',
      cursor: first ? plusDays(first.date, -1) : yesterday,
      legacyThrough:
        oldAccount?.cursor ??
        (oldAccount ? plusDays(localDay(oldAccount.firstGrantAt, tz), -1) : yesterday),
      policy: { mode: 'daily', restDays: 0, effectiveFrom: 'legacy', id: 'legacy' },
      segmentId: 'legacy',
      current: 0,
      longest: 0,
      historicalDailyLongest: 0,
      weeklyMilestonesInitialized: true,
      restWeek: '',
      restUsed: 0,
    };
  }
  const first = plusDays(state.cursor, 1),
    last = [plusDays(first, 365), yesterday].sort()[0];
  const actualRows = await c
    .collection<{ date: string }>('daily_activity')
    .find(
      { ...activeFilter(o), date: { $gte: first, $lte: plusDays(last, 6) } },
      { session: s, projection: { date: 1 } },
    )
    .limit(372)
    .toArray();
  const actual = new Set(actualRows.map((r) => r.date));
  const existing = await controls
    .find(
      { ...scope(o), kind: 'freeze-consumption', date: { $gte: first, $lte: last } },
      { session: s, projection: { date: 1, challengeId: 1 } },
    )
    .limit(366)
    .toArray();
  const grants = await controls
    .find({ ...scope(o), kind: 'reward-grant', remaining: { $gt: 0 } }, { session: s })
    .sort({ at: 1, _id: 1 })
    .limit(366)
    .toArray();
  const usedFreezes: string[] = [];
  const weeklyMilestones: number[] = [];
  let processed = 0;
  while (processed < 366) {
    const date = plusDays(state.cursor, 1);
    if (
      prefs?.pending &&
      prefs.pending.effectiveFrom <= date &&
      prefs.pending.effectiveFrom <= today
    ) {
      if (prefs.pending.mode !== state.policy.mode) {
        await controls.updateOne(
          { ...scope(o), challengeId: 'streak:history', sourceId: state.segmentId },
          {
            $setOnInsert: {
              ...scope(o),
              challengeId: 'streak:history',
              sourceId: state.segmentId,
              kind: 'streak-segment',
              policy: state.policy,
              current: state.current,
              longest: state.longest,
              endedAt: state.cursor,
              at,
            },
          },
          { session: s, upsert: true },
        );
        state.current = 0;
        state.longest = 0;
        state.segmentId = prefs.pending.id;
      }
      state.policy = prefs.pending;
      await controls.updateOne(
        { ...scope(o), challengeId: 'streak:policies', sourceId: prefs.pending.id },
        {
          $setOnInsert: {
            ...scope(o),
            challengeId: 'streak:policies',
            sourceId: prefs.pending.id,
            kind: 'streak-policy',
            ...prefs.pending,
            at,
          },
        },
        { session: s, upsert: true },
      );
      await controls.updateOne(
        preferenceKey(o),
        { $unset: { pending: '' }, $inc: { revision: 1 } },
        { session: s },
      );
      delete prefs.pending;
    }
    const weekly = state.policy.mode === 'weekly',
      end = weekly ? plusDays(weekStart(date), 6) : date;
    if (end >= today || end > last) break;
    const start = weekly ? weekStart(date) : date,
      week = weekStart(date),
      before = state.current;
    if (state.restWeek !== week) {
      state.restWeek = week;
      state.restUsed = 0;
    }
    const count = weekly
      ? Array.from({ length: 7 }, (_, i) => plusDays(start, i)).filter((d) => actual.has(d)).length
      : Number(actual.has(date));
    let outcome = 'idle';
    if (count >= (weekly ? 7 - state.policy.restDays : 1)) {
      state.current++;
      outcome = 'active';
    } else if (state.current > 0) {
      if (!weekly && state.restUsed < state.policy.restDays) {
        state.restUsed++;
        outcome = 'rest';
      } else if (
        existing.some(
          (r) =>
            r.date === end &&
            (weekly ? r.challengeId === 'streak:weekly' : r.challengeId === 'streak:daily'),
        )
      ) {
        outcome = 'freeze';
      } else {
        const boundary = dayBoundaries([end], tz)[1],
          grant =
            weekly || date > state.legacyThrough
              ? grants.find(
                  (g) => Number(g.remaining) > 0 && g.at instanceof Date && g.at < boundary,
                )
              : undefined;
        if (grant) {
          await controls.updateOne(
            { _id: grant._id, remaining: { $gt: 0 } },
            { $inc: { remaining: -1 } },
            { session: s },
          );
          grant.remaining = Number(grant.remaining) - 1;
          account.balance--;
          await controls.insertOne(
            {
              ...scope(o),
              challengeId: weekly ? 'streak:weekly' : 'streak:daily',
              sourceId: start,
              kind: 'freeze-consumption',
              rewardType: 'streak_freeze',
              amount: -1,
              date: end,
              periodStart: start,
              periodEnd: end,
              unit: weekly ? 'weeks' : 'days',
              at,
              sourceGrant: grant.challengeId,
              timezone: tz,
            },
            { session: s },
          );
          usedFreezes.push(end);
          outcome = 'freeze';
        } else {
          state.current = 0;
          outcome = 'reset';
        }
      }
    }
    if (weekly && outcome === 'active') {
      for (const threshold of WEEKLY_STREAK_MILESTONES) {
        if (before >= threshold || state.current < threshold) continue;
        const historical = end !== plusDays(weekStart(today), -1);
        const receipt = await controls.updateOne(
          { ...scope(o), challengeId: 'streak:milestone:weekly', sourceId: String(threshold) },
          {
            $setOnInsert: {
              ...scope(o),
              challengeId: 'streak:milestone:weekly',
              sourceId: String(threshold),
              kind: 'streak-milestone',
              mode: 'weekly',
              threshold,
              periodEnd: end,
              at,
              suppressed: historical,
            },
          },
          { session: s, upsert: true },
        );
        if (receipt.upsertedCount && !historical) weeklyMilestones.push(threshold);
      }
    }
    state.longest = Math.max(state.longest, state.current);
    if (!weekly)
      state.historicalDailyLongest = Math.max(state.historicalDailyLongest, state.longest);
    await controls.insertOne(
      {
        ...scope(o),
        challengeId: weekly ? 'streak:period:weekly' : 'streak:period:daily',
        sourceId: start,
        kind: 'streak-period',
        date: end,
        periodStart: start,
        periodEnd: end,
        policy: state.policy,
        segmentId: state.segmentId,
        actualDays: count,
        outcome,
        before,
        after: state.current,
        longest: state.longest,
        at,
      },
      { session: s },
    );
    if (outcome === 'rest')
      await controls.insertOne(
        {
          ...scope(o),
          challengeId: 'streak:rest',
          sourceId: date,
          kind: 'rest-consumption',
          date,
          weekStart: week,
          policyId: state.policy.id,
          at,
        },
        { session: s },
      );
    state.cursor = end;
    processed += weekly ? 7 : 1;
  }
  await states.replaceOne(key(o), state, { session: s, upsert: true });
  await c
    .collection<RewardAccount>('personal_challenge_credits')
    .updateOne(
      rewardAccountKey(o),
      { $set: { balance: account.balance, cursor: state.cursor } },
      { session: s },
    );
  return { ...(await personalStreakView(c, o, at, tz, s, state)), usedFreezes, weeklyMilestones };
}

/** Reminder presentation only. Rest/Freeze settlement remains in the reconciler. */
export function streakReminder(
  personal: {
    mode: 'daily' | 'weekly';
    currentStreak: number;
    reconciliationPending: boolean;
    activeToday: boolean;
    remainingRestDays: number | null;
    currentWeek: { activeDays: number; requiredDays: number };
  },
  balance: number,
  today: string,
) {
  const weekly = personal.mode === 'weekly';
  const eligible =
    !personal.reconciliationPending &&
    personal.currentStreak > 0 &&
    (weekly
      ? today === plusDays(weekStart(today), 6) &&
        personal.currentWeek.activeDays < personal.currentWeek.requiredDays
      : !personal.activeToday && (personal.remainingRestDays ?? 0) === 0);
  const protectedByFreeze = balance > 0;
  return {
    eligible,
    protectedByFreeze,
    title: protectedByFreeze
      ? 'Your streak has Freeze protection'
      : weekly
        ? 'Your weekly streak is at risk'
        : 'Your daily streak is at risk',
    description: protectedByFreeze
      ? 'One Streak Freeze will protect your streak if the target remains unmet.'
      : weekly
        ? 'Your weekly activity target is still incomplete.'
        : 'Complete a task today to keep your streak going.',
  };
}
