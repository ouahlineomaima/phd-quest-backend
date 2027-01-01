import { createHash } from 'node:crypto';
import type { Connection, ClientSession } from 'mongoose';
import type {
  Competition,
  CompetitionMember,
  SocialEvidence,
} from '../../persistence/interfaces/social.interface';
import type { SocialMetric } from '../../persistence/enums/social.enums';
import type { FocusSession } from '../../../focus-sessions/persistence/interfaces/focus-session.interface';
import { FocusKind, FocusState } from '../../../focus-sessions/persistence/enums/focus.enums';
import { localDateAt } from '../../../../common/application-clock';
const key = (...parts: string[]) => createHash('sha256').update(parts.join(':')).digest('hex');
type Owner = { userId: string; workspaceId: string };
/** Serialize research mutations and settlement on the same competition fence. */
export async function fenceCompetitions(
  connection: Connection,
  owner: Owner,
  session: ClientSession,
) {
  const members = await connection
    .collection<CompetitionMember>('competition_members')
    .find(
      {
        userId: owner.userId,
        workspaceId: owner.workspaceId,
        $or: [{ status: 'accepted' }, { status: 'withdrawn', stakesRetained: true }],
        final: { $exists: false },
      },
      { session, projection: { competitionId: 1 } },
    )
    .limit(101)
    .toArray();
  if (members.length > 100) throw new Error('Social participation safety bound exceeded.');
  if (members.length)
    await connection.collection<Competition>('competitions').updateMany(
      {
        _id: { $in: members.map((m) => m.competitionId) },
        state: { $in: ['scheduled', 'active'] },
      },
      { $inc: { fence: 1 } },
      { session },
    );
}
export function longestRun(dates: string[]) {
  let best = 0,
    current = 0,
    last = -Infinity;
  for (const date of [...new Set(dates)].sort()) {
    const day = Date.parse(date + 'T00:00:00Z') / 86400000;
    current = day === last + 1 ? current + 1 : 1;
    best = Math.max(best, current);
    last = day;
  }
  return best;
}
export async function socialEvidence(
  connection: Connection,
  session: ClientSession,
  owner: Owner,
  metric: SocialMetric,
  source: string,
  at: Date,
  value: number,
  extra: Partial<Pick<SocialEvidence, 'kind' | 'from' | 'to' | 'sessionId'>> = {},
  onlyCompetition?: string,
) {
  if (!session.inTransaction())
    throw new Error('Scoring evidence requires a research transaction.');
  const members = await connection
    .collection<CompetitionMember>('competition_members')
    .find(
      {
        userId: owner.userId,
        workspaceId: owner.workspaceId,
        $or: [{ status: 'accepted' }, { status: 'withdrawn', stakesRetained: true }],
        final: { $exists: false },
      },
      { session },
    )
    .limit(101)
    .toArray();
  for (const member of members) {
    if (onlyCompetition && member.competitionId !== onlyCompetition) continue;
    const competitions = connection.collection<Competition>('competitions');
    const competition = await competitions.findOne(
      {
        _id: member.competitionId,
        metric,
        startsAt: { $lte: at },
        endsAt: { $gt: at },
        state: { $in: ['scheduled', 'active'] },
      },
      { session },
    );
    if (!competition || member.version !== competition.version) continue;
    if (
      member.status === 'withdrawn' &&
      (competition.mode !== 'high-stakes' ||
        !member.withdrawnAt ||
        member.withdrawnAt < competition.startsAt)
    )
      continue;
    const evidence = connection.collection<SocialEvidence>('social_activity_evidence');
    const id = key(competition._id, owner.userId, metric, source);
    const inserted = await evidence.updateOne(
      { _id: id },
      {
        $setOnInsert: {
          _id: id,
          competitionId: competition._id,
          userId: owner.userId,
          workspaceId: owner.workspaceId,
          metric,
          source,
          at,
          value,
          kind: 'event',
          ...extra,
        },
      },
      { upsert: true, session },
    );
    if (!inserted.upsertedCount || extra.kind === 'interval') continue;
    let score = member.score + value,
      days = member.streakDays;
    if (metric === 'streak') {
      const date = localDateAt(at, competition.timezone);
      days = [...(days ?? [])];
      const existing = days.find((d) => d.date === date);
      if (!existing) days.push({ date, at });
      else if (at < existing.at) existing.at = at;
      score = longestRun(days.map((d) => d.date));
    }
    await connection.collection<CompetitionMember>('competition_members').updateOne(
      { _id: member._id, version: competition.version },
      {
        $set: {
          score,
          ...(days ? { streakDays: days } : {}),
          ...(competition.type === 'race' &&
          competition.target !== null &&
          score >= competition.target &&
          !member.targetAchievedAt
            ? { targetAchievedAt: at }
            : {}),
        },
      },
      { session },
    );
    await competitions.updateOne(
      { _id: competition._id },
      { $max: { lastEvidenceAt: at } },
      { session },
    );
  }
}
export async function socialFocusChange(
  connection: Connection,
  session: ClientSession,
  owner: Owner,
  before: FocusSession,
  after: FocusSession,
) {
  if (before.kind === FocusKind.Break) return;
  if (!before.discardedAt && after.discardedAt) {
    const receipts = await connection
      .collection<SocialEvidence>('social_activity_evidence')
      .find(
        {
          userId: owner.userId,
          workspaceId: owner.workspaceId,
          sessionId: before.sessionId,
          kind: 'event',
          source: 'final:' + before.sessionId,
        },
        { session },
      )
      .limit(100)
      .toArray();
    for (const receipt of receipts) {
      const c = await connection.collection<Competition>('competitions').findOne(
        {
          _id: receipt.competitionId,
          state: { $in: ['scheduled', 'active'] },
          endsAt: { $gt: after.discardedAt },
        },
        { session },
      );
      if (!c) continue;
      if (
        c.type === 'race' &&
        (await connection
          .collection<CompetitionMember>('competition_members')
          .findOne(
            { competitionId: c._id, status: 'accepted', targetAchievedAt: { $type: 'date' } },
            { session },
          ))
      )
        continue;
      await socialEvidence(
        connection,
        session,
        owner,
        'focus',
        'discard:' + before.sessionId,
        after.discardedAt,
        -receipt.value,
        {},
        receipt.competitionId,
      );
    }
    return;
  }
  const delta = (after.confirmedMilliseconds ?? 0) - (before.confirmedMilliseconds ?? 0);
  if (before.state === FocusState.Running && before.intervalStartedAt && delta > 0) {
    const from = before.intervalStartedAt,
      to = new Date(from.getTime() + delta);
    await socialEvidence(
      connection,
      session,
      owner,
      'focus',
      'interval:' + before.sessionId + ':' + (before.editVersion ?? from.toISOString()),
      after.lastHeartbeatAt ?? to,
      delta,
      { kind: 'interval', from, to, sessionId: before.sessionId },
    );
  }
  if (
    after.state !== FocusState.Stopped ||
    before.state === FocusState.Stopped ||
    !after.endedAt ||
    after.discardedAt
  )
    return;
  const members = await connection
    .collection<CompetitionMember>('competition_members')
    .find(
      {
        userId: owner.userId,
        workspaceId: owner.workspaceId,
        $or: [{ status: 'accepted' }, { stakesRetained: true }],
        final: { $exists: false },
      },
      { session },
    )
    .limit(100)
    .toArray();
  for (const member of members) {
    const c = await connection.collection<Competition>('competitions').findOne(
      {
        _id: member.competitionId,
        metric: 'focus',
        state: { $in: ['scheduled', 'active'] },
        startsAt: { $lte: after.endedAt },
        endsAt: { $gt: after.endedAt },
      },
      { session },
    );
    if (!c || member.version !== c.version) continue;
    const [sum] = await connection
      .collection<SocialEvidence>('social_activity_evidence')
      .aggregate<{ value: number }>(
        [
          {
            $match: {
              competitionId: c._id,
              userId: owner.userId,
              sessionId: before.sessionId,
              kind: 'interval',
            },
          },
          {
            $group: {
              _id: null,
              value: {
                $sum: {
                  $max: [
                    0,
                    { $subtract: [{ $min: ['$to', c.endsAt] }, { $max: ['$from', c.startsAt] }] },
                  ],
                },
              },
            },
          },
        ],
        { session },
      )
      .toArray();
    // One final receipt per session/competition. Corrections and later deletion never rewrite it.
    const amount = Math.floor((sum?.value ?? 0) / 1000);
    // Restrict to this member: socialEvidence otherwise finds overlapping competitions;
    // each has its own proven interval window and therefore its own amount.
    const evidence = connection.collection<SocialEvidence>('social_activity_evidence'),
      id = key(c._id, owner.userId, 'focus', 'final:' + before.sessionId);
    const inserted = await evidence.updateOne(
      { _id: id },
      {
        $setOnInsert: {
          _id: id,
          competitionId: c._id,
          userId: owner.userId,
          workspaceId: owner.workspaceId,
          source: 'final:' + before.sessionId,
          metric: 'focus',
          kind: 'event',
          at: after.endedAt,
          value: amount,
          sessionId: before.sessionId,
        },
      },
      { session, upsert: true },
    );
    if (inserted.upsertedCount) {
      const score = member.score + amount;
      await connection.collection<CompetitionMember>('competition_members').updateOne(
        { _id: member._id },
        {
          $set: {
            score,
            ...(c.type === 'race' && score >= c.target! && !member.targetAchievedAt
              ? { targetAchievedAt: after.endedAt }
              : {}),
          },
        },
        { session },
      );
      await connection
        .collection<Competition>('competitions')
        .updateOne({ _id: c._id }, { $max: { lastEvidenceAt: after.endedAt } }, { session });
    }
  }
}
export async function freezeRestoredCompetitionWork(
  connection: Connection,
  session: ClientSession,
  owner: Owner,
  at: Date,
) {
  await fenceCompetitions(connection, owner, session);
  const ongoing = await competitionRestoreContext(connection, owner, at, session);
  await connection.collection<CompetitionMember>('competition_members').updateMany(
    {
      userId: owner.userId,
      workspaceId: owner.workspaceId,
      status: 'accepted',
      competitionId: { $in: ongoing.ids },
    },
    { $set: { status: 'withdrawn', withdrawnAt: at, reason: 'workspace-restored' } },
    { session },
  );
}
export async function competitionRestoreContext(
  connection: Connection,
  owner: Owner,
  at: Date,
  session?: ClientSession,
) {
  const members = await connection
    .collection<CompetitionMember>('competition_members')
    .find(
      {
        userId: owner.userId,
        workspaceId: owner.workspaceId,
        status: 'accepted',
        final: { $exists: false },
      },
      { session, projection: { competitionId: 1, version: 1 } },
    )
    .limit(100)
    .toArray();
  const competitions = await connection
    .collection<Competition>('competitions')
    .find(
      {
        _id: { $in: members.map((m) => m.competitionId) },
        state: { $in: ['scheduled', 'active'] },
        endsAt: { $gt: at },
      },
      { session, projection: { version: 1, type: 1 } },
    )
    .limit(100)
    .toArray();
  const achieved = await connection
    .collection<CompetitionMember>('competition_members')
    .find(
      {
        competitionId: { $in: competitions.filter((c) => c.type === 'race').map((c) => c._id) },
        status: 'accepted',
        targetAchievedAt: { $type: 'date', $lte: at },
      },
      { session, projection: { competitionId: 1 } },
    )
    .limit(2000)
    .toArray();
  const ongoing = competitions.filter((c) => !achieved.some((m) => m.competitionId === c._id));
  const values = ongoing
    .map(
      (c) =>
        c._id + ':' + c.version + ':' + members.find((m) => m.competitionId === c._id)!.version,
    )
    .sort();
  return { count: values.length, ids: ongoing.map((c) => c._id), fingerprint: key(...values) };
}
export const restoreScoringDigest = (digest: string, fingerprint: string) =>
  key(digest, fingerprint);
