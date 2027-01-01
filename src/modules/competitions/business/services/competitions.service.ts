import { Injectable, NotFoundException, ConflictException } from '@nestjs/common';
import { Types } from 'mongoose';
import type { ClientSession } from 'mongoose';
import { randomUUID } from 'node:crypto';
import {
  SocialRepository,
  literalSearch,
  pageInfo,
} from '../../../social/persistence/repositories/social.repository';
import { NotificationsService } from '../../../notifications/business/services/notifications.service';
import type {
  Competition,
  CompetitionMember,
} from '../../../social/persistence/interfaces/social.interface';
import type {
  CompetitionDto,
  EditCompetitionDto,
  CompetitionQuery,
} from '../../../social/api/dtos/social.dto';
import type { AuthenticatedIdentity } from '../../../auth/api/contracts/auth-context';
import { longestRun } from '../../../social/business/services/social-evidence';
import { competitionRules, ranked } from './competition-rules';
import { competitionRewardRules } from './competition-reward-policy';
import { settleRewardCompetition, registeredMember } from './competition-reward-settlement';
import type { Penalty } from '../../../challenges/business/services/reward-accounting';
import { ApplicationClock } from '../../../../common/application-clock';
@Injectable()
export class CompetitionsService {
  constructor(
    private readonly repo: SocialRepository,
    private readonly notifications: NotificationsService,
    private readonly calendar: ApplicationClock,
  ) {}
  private async record(id: string, session: ClientSession) {
    const row = await this.repo.collection('competitions').findOne({ _id: id }, { session });
    if (!row) throw new NotFoundException();
    return row;
  }
  private async member(id: string, user: string, session: ClientSession) {
    const row = await this.repo
      .collection('competition_members')
      .findOne({ competitionId: id, userId: user }, { session });
    if (!row) throw new NotFoundException();
    return row;
  }
  private async members(id: string, session: ClientSession) {
    return this.repo
      .collection('competition_members')
      .find({ competitionId: id }, { session })
      .sort({ _id: 1 })
      .limit(20)
      .toArray();
  }
  private checkVersion(c: Competition, version: number) {
    if (c.version !== version)
      throw new ConflictException(
        'Rules or invitation changed. Read the latest version before acting.',
      );
  }
  private prestart(c: Competition) {
    if (c.state !== 'scheduled' || this.repo.clock.now() >= c.startsAt)
      throw new ConflictException(
        'This operation is only available before the competition starts.',
      );
  }
  async create(identity: AuthenticatedIdentity, input: CompetitionDto) {
    return this.repo.write(identity, async (session) => {
      if (
        (await this.repo.collection('competition_members').countDocuments(
          {
            userId: identity.userId,
            $or: [
              { status: { $in: ['invited', 'accepted'] } },
              { status: 'withdrawn', stakesRetained: true },
            ],
            final: { $exists: false },
          },
          { session },
        )) >= 100
      )
        throw new ConflictException(
          'Resolve existing participation before creating another competition.',
        );
      const now = this.repo.clock.now(),
        id = randomUUID(),
        workspaceId = await this.repo.workspace(identity.userId, session);
      const competition: Competition = {
        _id: id,
        creator: identity.userId,
        ...competitionRules(input, identity.user.timezone, now),
        ...competitionRewardRules(input),
        state: 'scheduled',
        version: 1,
        fence: 0,
        createdAt: now,
        updatedAt: now,
        completedAt: null,
        reason: null,
        winners: [],
      };
      await this.repo.collection('competitions').insertOne(competition, { session });
      await this.repo.collection('competition_members').insertOne(
        {
          _id: id + ':' + identity.userId,
          competitionId: id,
          userId: identity.userId,
          workspaceId,
          status: 'accepted',
          version: 1,
          invitedAt: now,
          acceptedAt: now,
          withdrawnAt: null,
          score: 0,
          targetAchievedAt: null,
          ...(competition.mode === 'high-stakes' ? { highStakesConsentAt: now } : {}),
        },
        { session },
      );
      return this.publicRules(competition);
    });
  }
  edit(identity: AuthenticatedIdentity, id: string, input: EditCompetitionDto) {
    return this.repo.write(identity, async (session) => {
      await this.repo.fenceParticipants(id, session);
      const c = await this.record(id, session);
      if (c.creator !== identity.userId) throw new NotFoundException();
      this.prestart(c);
      this.checkVersion(c, input.version);
      const fields = competitionRules(input, c.timezone, this.repo.clock.now());
      if (c.rewardPolicy) {
        const financial = competitionRewardRules(
          { ...input, acceptHighStakes: true },
          c.rewardPolicy,
        );
        if (
          ['type', 'metric', 'target', 'startDate', 'endDate'].some(
            (key) => fields[key as keyof typeof fields] !== c[key as keyof Competition],
          ) ||
          financial.mode !== c.mode ||
          JSON.stringify(financial.rewardPolicy) !== JSON.stringify(c.rewardPolicy)
        )
          throw new ConflictException('Rewards and scoring are locked after participation begins.');
      }
      const rulesChanged = ['type', 'metric', 'target', 'startDate', 'endDate'].some(
        (key) => fields[key as keyof typeof fields] !== c[key as keyof Competition],
      );
      const version = c.version + (rulesChanged ? 1 : 0),
        updatedAt = this.repo.clock.now();
      await this.repo
        .collection('competitions')
        .updateOne({ _id: id }, { $set: { ...fields, version, updatedAt } }, { session });
      if (rulesChanged)
        for (const m of await this.members(id, session)) {
          if (m.userId === identity.userId) {
            await this.repo
              .collection('competition_members')
              .updateOne({ _id: m._id }, { $set: { version } }, { session });
            continue;
          }
          if (m.status === 'withdrawn') continue;
          await this.repo.collection('competition_members').updateOne(
            { _id: m._id },
            {
              $set: {
                status: 'invited',
                version,
                acceptedAt: null,
                score: 0,
                targetAchievedAt: null,
                streakDays: [],
              },
            },
            { session },
          );
          await this.notifications.emit(
            session,
            m.userId,
            identity.userId,
            'competition-invitation',
            id,
            version,
            'Competition rules changed — accept the renewed invitation',
            true,
          );
        }
      return {
        ...this.publicRules({ ...c, ...fields, version, updatedAt }),
        acceptancesReset: rulesChanged,
      };
    });
  }
  async invite(identity: AuthenticatedIdentity, id: string, userId: string, version: number) {
    await this.repo.rate(identity.userId, 'competition-invite', 40);
    return this.repo.write(identity, async (session) => {
      await this.repo.fenceParticipants(id, session);
      const c = await this.record(id, session);
      if (c.creator !== identity.userId) throw new NotFoundException();
      this.prestart(c);
      this.checkVersion(c, version);
      await this.repo.requireFriend(identity.userId, userId, session);
      if (
        (await this.repo.collection('competition_members').countDocuments(
          {
            userId,
            $or: [
              { status: { $in: ['invited', 'accepted'] } },
              { status: 'withdrawn', stakesRetained: true },
            ],
            final: { $exists: false },
          },
          { session },
        )) >= 100
      )
        throw new ConflictException(
          'This recipient cannot receive another competition invitation.',
        );
      if (
        await this.repo
          .collection('competition_members')
          .findOne({ competitionId: id, userId }, { session })
      )
        throw new ConflictException(
          'This person already has an invitation or participation record.',
        );
      const workspaceId = await this.repo.workspace(userId, session),
        now = this.repo.clock.now();
      await this.repo.collection('competition_members').insertOne(
        {
          _id: id + ':' + userId,
          competitionId: id,
          userId,
          workspaceId,
          status: 'invited',
          version: c.version,
          invitedAt: now,
          acceptedAt: null,
          withdrawnAt: null,
          score: 0,
          targetAchievedAt: null,
        },
        { session },
      );
      await this.notifications.emit(
        session,
        userId,
        identity.userId,
        'competition-invitation',
        id,
        c.version,
        'Competition invitation',
        true,
      );
      return { invited: true, version: c.version };
    });
  }
  respond(
    identity: AuthenticatedIdentity,
    id: string,
    action: 'accept' | 'decline',
    version: number,
    acceptHighStakes = false,
  ) {
    return this.repo.write(identity, async (session) => {
      await this.repo.fenceParticipants(id, session);
      const c = await this.record(id, session);
      this.prestart(c);
      this.checkVersion(c, version);
      const m = await this.member(id, identity.userId, session);
      if (action === 'accept' && c.mode === 'high-stakes' && acceptHighStakes !== true)
        throw new ConflictException('Read and explicitly accept the High Stakes consequences.');
      if (m.status !== 'invited' || m.version !== version)
        throw new ConflictException('This invitation is no longer current.');
      const workspaceId = await this.repo.workspace(identity.userId, session);
      await this.repo.collection('competition_members').updateOne(
        { _id: m._id },
        {
          $set: {
            status: action === 'accept' ? 'accepted' : 'declined',
            workspaceId,
            acceptedAt: action === 'accept' ? this.repo.clock.now() : null,
            ...(action === 'accept' && c.mode === 'high-stakes'
              ? { highStakesConsentAt: this.repo.clock.now() }
              : {}),
          },
        },
        { session },
      );
      return { status: action === 'accept' ? 'accepted' : 'declined', version };
    });
  }
  withdraw(identity: AuthenticatedIdentity, id: string) {
    return this.repo.write(identity, async (session) => {
      await this.repo.fenceParticipants(id, session);
      let c = await this.record(id, session);
      c = await this.settle(c, session);
      if (c.state === 'completed' || c.state === 'cancelled')
        throw new ConflictException('This competition has finished.');
      const m = await this.member(id, identity.userId, session);
      if (m.status !== 'accepted')
        throw new ConflictException('Only an accepted participant can withdraw.');
      if ((await this.members(id, session)).some((row) => row.targetAchievedAt))
        throw new ConflictException(
          'A target achievement is settling. Refresh the outcome before acting.',
        );
      await this.repo.collection('competition_members').updateOne(
        { _id: m._id },
        {
          $set: {
            status: 'withdrawn',
            withdrawnAt: this.repo.clock.now(),
            reason: 'participant-withdrawal',
            ...(c.mode === 'high-stakes' && this.repo.clock.now() >= c.startsAt
              ? { stakesRetained: true }
              : {}),
          },
        },
        { session },
      );
      if (c.creator === identity.userId && c.state === 'scheduled')
        await this.finish(c, session, 'cancelled', 'creator-withdrew', this.repo.clock.now());
      else if (
        c.state === 'active' &&
        c.mode !== 'high-stakes' &&
        (await this.repo
          .collection('competition_members')
          .countDocuments({ competitionId: id, status: 'accepted' }, { session })) < 2
      )
        await this.finish(
          c,
          session,
          'cancelled',
          'insufficient-remaining-participants',
          this.repo.clock.now(),
        );
      return { withdrawn: true };
    });
  }
  async reconcileVictories(identity: AuthenticatedIdentity) {
    // Bounded, owned target achievements only. Normal settlement retains all fences,
    // immutable results and strict timestamp ordering; this is not a scoring shortcut.
    const rows = await this.repo
      .collection('competition_members')
      .find(
        {
          userId: identity.userId,
          status: 'accepted',
          final: { $exists: false },
          targetAchievedAt: { $type: 'date' },
        },
        { projection: { competitionId: 1 } },
      )
      .limit(100)
      .toArray();
    for (const row of rows) await this.process(row.competitionId);
  }
  cancel(identity: AuthenticatedIdentity, id: string, version: number) {
    return this.repo.write(identity, async (session) => {
      await this.repo.fenceParticipants(id, session);
      const c = await this.record(id, session);
      if (c.creator !== identity.userId) throw new NotFoundException();
      this.prestart(c);
      this.checkVersion(c, version);
      await this.finish(c, session, 'cancelled', 'creator-cancelled', this.repo.clock.now());
      return { cancelled: true };
    });
  }
  private publicRules(c: Competition) {
    const { creator, ...fields } = c;
    return {
      id: c._id,
      title: fields.title,
      description: fields.description,
      type: fields.type,
      metric: fields.metric,
      target: fields.target,
      startDate: fields.startDate,
      endDate: fields.endDate,
      startsAt: fields.startsAt,
      endsAt: fields.endsAt,
      timezone: fields.timezone,
      state: fields.state,
      version: fields.version,
      completedAt: fields.completedAt,
      reason: fields.reason,
      winners: fields.winners,
      creatorId: creator,
      winnerCount: c.winnerCount ?? c.winners.length,
      mode: c.mode ?? 'classic',
      rewardPolicy: c.rewardPolicy ?? null,
      rulesLocked: !!c.rewardPolicy,
      rewardSettlement: c.rewardSettlement
        ? {
            phase: c.rewardSettlement.phase,
            valid: c.rewardSettlement.valid,
            voidReason: c.rewardSettlement.voidReason,
          }
        : null,
    };
  }
  async detail(identity: AuthenticatedIdentity, id: string, page = 1, pageSize = 20) {
    return this.repo.read(async (session) => {
      const c = await this.record(id, session),
        mine = await this.member(id, identity.userId, session),
        now = this.repo.clock.now();
      const penalty = c.rewardPolicy
        ? await this.repo.connection.collection<Penalty>('personal_challenge_credits').findOne(
            {
              workspaceId: mine.workspaceId,
              userId: identity.userId,
              kind: 'penalty',
              challengeId: 'competition:' + c._id,
            },
            { session },
          )
        : null;
      const ownReward = mine.rewardResult
        ? {
            ...mine.rewardResult,
            ...(penalty
              ? {
                  freezesForfeited: penalty.paidFreeze,
                  xpDeducted: penalty.paidXp,
                  pendingXp: penalty.remainingXp,
                }
              : {}),
          }
        : undefined;
      const total = await this.repo
        .collection('competition_members')
        .countDocuments({ competitionId: id }, { session });
      const acceptedCount = await this.repo
        .collection('competition_members')
        .countDocuments({ competitionId: id, status: 'accepted' }, { session });
      const rows = c.rewardPolicy
          ? await this.repo
              .collection('competition_members')
              .aggregate<
                CompetitionMember & {
                  displayRank: number;
                }
              >(
                [
                  { $match: { competitionId: id } },
                  {
                    $set: {
                      displayScore: { $ifNull: ['$final.score', '$score'] },
                      displayEligible: {
                        $or: [
                          { $eq: ['$status', 'accepted'] },
                          {
                            $and: [
                              { $eq: [c.mode, 'high-stakes'] },
                              { $eq: ['$status', 'withdrawn'] },
                              { $gte: ['$withdrawnAt', c.startsAt] },
                            ],
                          },
                        ],
                      },
                    },
                  },
                  { $set: { rankingScore: { $cond: ['$displayEligible', '$displayScore', -1] } } },
                  {
                    $setWindowFields: {
                      sortBy: { rankingScore: -1 },
                      output: { displayRank: { $rank: {} } },
                    },
                  },
                  { $sort: { rankingScore: -1, _id: 1 } },
                  { $skip: (page - 1) * pageSize },
                  { $limit: pageSize },
                  { $unset: ['rankingScore', 'displayScore', 'displayEligible'] },
                ],
                { session },
              )
              .toArray()
          : await this.members(id, session),
        visible = mine.acceptedAt !== null || c.creator === identity.userId;
      const [global] = await this.repo
        .collection('competition_members')
        .aggregate<{ count: number; top: number }>(
          [
            {
              $match: {
                competitionId: id,
                $or: [
                  { status: 'accepted' },
                  ...(c.mode === 'high-stakes' ? [{ stakesRetained: true }] : []),
                ],
              },
            },
            {
              $group: {
                _id: null,
                count: { $sum: 1 },
                top: { $max: { $ifNull: ['$final.score', '$score'] } },
              },
            },
          ],
          { session },
        )
        .toArray();
      const firstTarget =
        c.type === 'race'
          ? await this.repo.collection('competition_members').findOne(
              {
                competitionId: id,
                targetAchievedAt: { $type: 'date' },
                $or: [
                  { status: 'accepted' },
                  ...(c.mode === 'high-stakes' ? [{ stakesRetained: true }] : []),
                ],
              },
              { session, sort: { targetAchievedAt: 1, _id: 1 } },
            )
          : null;
      const targetAt = firstTarget?.targetAchievedAt;
      const effectiveState =
        c.state === 'completed' || c.state === 'cancelled'
          ? c.state
          : now < c.startsAt
            ? 'scheduled'
            : acceptedCount < 2 && c.mode !== 'high-stakes'
              ? 'cancelled'
              : now >= c.endsAt || (c.type === 'race' && targetAt)
                ? 'completed'
                : 'active';
      const cutoff = c.type === 'race' && targetAt ? targetAt : c.endsAt;
      const provisional =
        !c.rewardPolicy && effectiveState === 'completed' && c.state !== 'completed'
          ? await this.finalScores(c, cutoff, !!targetAt, session)
          : null;
      const users = await this.repo.connection
        .collection('auth_users')
        .find(
          {
            _id: {
              $in: (visible ? rows.map((m) => m.userId) : [c.creator]).map(
                (id) => new Types.ObjectId(id),
              ),
            },
          },
          { session, projection: { displayName: 1 } },
        )
        .toArray();
      let standings = ranked(
        rows.map((m) => ({
          userId: m.userId,
          displayName: String(
            users.find((u) => u._id.toString() === m.userId)?.displayName ?? 'Researcher',
          ),
          status: m.status,
          score:
            effectiveState === 'scheduled'
              ? 0
              : (m.final?.score ?? provisional?.get(m.userId) ?? m.score),
          eligible: m.final?.eligible ?? (registeredMember(c, m) && effectiveState !== 'cancelled'),
          rank: m.final?.rank ?? ('displayRank' in m ? Number(m.displayRank) : null),
          rewardResult: m.rewardResult,
          winner: m.final?.winner ?? false,
          targetAchievedAt: m.targetAchievedAt,
        })),
        effectiveState !== 'scheduled',
      );
      if (c.rewardPolicy)
        standings = standings.map((r) => ({
          ...r,
          rank:
            r.eligible && effectiveState !== 'scheduled'
              ? (rows.find((m) => m.userId === r.userId)?.final?.rank ??
                ('displayRank' in rows.find((m) => m.userId === r.userId)!
                  ? Number(
                      (
                        rows.find((m) => m.userId === r.userId)! as CompetitionMember & {
                          displayRank?: number;
                        }
                      ).displayRank,
                    )
                  : null))
              : null,
        }));
      const ownEligible =
        registeredMember(c, mine) && !['scheduled', 'cancelled'].includes(effectiveState);
      const ownRank = ownEligible
        ? (mine.final?.rank ??
          standings.find((m) => m.userId === mine.userId)?.rank ??
          1 +
            (await this.repo.collection('competition_members').countDocuments(
              {
                competitionId: id,
                $or: [
                  { status: 'accepted' },
                  ...(c.mode === 'high-stakes' ? [{ stakesRetained: true }] : []),
                ],
                $expr: { $gt: [{ $ifNull: ['$final.score', '$score'] }, mine.score] },
              },
              { session },
            )))
        : null;
      return {
        ...this.publicRules(c),
        creatorName: String(
          users.find((u) => u._id.toString() === c.creator)?.displayName ?? 'Researcher',
        ),
        participantCount: total,
        invitationCount: Math.max(0, total - 1),
        participantPagination: pageInfo(page, pageSize, total),
        acceptedCount,
        rankedCount:
          visible && !['scheduled', 'cancelled'].includes(effectiveState)
            ? (global?.count ?? 0)
            : 0,
        leadingScore:
          visible && !['scheduled', 'cancelled'].includes(effectiveState)
            ? (global?.top ?? 0)
            : null,
        winnerNames:
          c.state === 'completed' && visible
            ? standings.filter((m) => m.winner).map((m) => m.displayName)
            : [],
        state: effectiveState,
        persistedState: c.state,
        finalized:
          (c.state === 'completed' || c.state === 'cancelled') &&
          (!c.rewardPolicy || c.rewardSettlement?.phase === 'complete'),
        settlementPending:
          effectiveState !== c.state ||
          (!!c.rewardPolicy && !!c.rewardSettlement && c.rewardSettlement.phase !== 'complete'),
        currentUser: {
          status: mine.status,
          rewardResult: ownReward,
          rank: ownRank,
          score:
            effectiveState === 'scheduled'
              ? 0
              : (mine.final?.score ?? provisional?.get(mine.userId) ?? mine.score),
        },
        participants: visible
          ? standings.map((r) => ({
              ...r,
              rewardResult:
                r.userId === identity.userId
                  ? ownReward
                  : r.rewardResult
                    ? { ...r.rewardResult, xpDeducted: 0, pendingXp: 0 }
                    : undefined,
            }))
          : [],
        permittedActions: {
          edit: c.creator === identity.userId && effectiveState === 'scheduled',
          invite: c.creator === identity.userId && effectiveState === 'scheduled',
          accept:
            mine.status === 'invited' &&
            mine.version === c.version &&
            effectiveState === 'scheduled',
          decline:
            mine.status === 'invited' &&
            mine.version === c.version &&
            effectiveState === 'scheduled',
          withdraw: mine.status === 'accepted' && ['scheduled', 'active'].includes(effectiveState),
        },
        units: c.metric === 'focus' ? 'measured-seconds' : c.metric === 'streak' ? 'days' : 'count',
        coverage: 'prospective-server-observed-evidence',
      };
    });
  }
  async list(identity: AuthenticatedIdentity, query: CompetitionQuery) {
    return this.repo.read(async (session) => {
      const now = this.repo.clock.now();
      const filter =
        query.list === 'invitations'
          ? { 'c.state': 'scheduled', 'c.startsAt': { $gt: now }, status: 'invited' }
          : query.list === 'upcoming'
            ? { 'c.state': 'scheduled', 'c.startsAt': { $gt: now }, status: 'accepted' }
            : query.list === 'active'
              ? {
                  'c.state': { $in: ['scheduled', 'active'] },
                  'c.startsAt': { $lte: now },
                  'c.endsAt': { $gt: now },
                  status: 'accepted',
                }
              : {
                  $or: [
                    { 'c.state': { $in: ['completed', 'cancelled'] } },
                    { status: { $in: ['declined', 'withdrawn'] } },
                    { 'c.endsAt': { $lte: now } },
                  ],
                };
      const [result] = await this.repo
        .collection('competition_members')
        .aggregate<{ items: Competition[]; count: { total: number }[] }>(
          [
            { $match: { userId: identity.userId } },
            {
              $lookup: {
                from: 'competitions',
                localField: 'competitionId',
                foreignField: '_id',
                as: 'c',
              },
            },
            { $unwind: '$c' },
            { $match: filter },
            ...(query.search
              ? [{ $match: { 'c.title': { $regex: literalSearch(query.search), $options: 'i' } } }]
              : []),
            { $sort: { 'c.startsAt': -1, _id: -1 } },
            {
              $facet: {
                count: [{ $count: 'total' }],
                items: [
                  { $skip: (query.page - 1) * query.pageSize },
                  { $limit: query.pageSize },
                  { $replaceWith: '$c' },
                ],
              },
            },
          ],
          { session },
        )
        .toArray();
      const competitions = result?.items ?? [];
      const members = await this.repo
        .collection('competition_members')
        .aggregate<
          CompetitionMember & {
            globalRank: number;
          }
        >(
          [
            { $match: { competitionId: { $in: competitions.map((c) => c._id) } } },
            {
              $set: {
                rankingScore: {
                  $cond: [
                    { $or: [{ $eq: ['$status', 'accepted'] }, { $eq: ['$stakesRetained', true] }] },
                    { $ifNull: ['$final.score', '$score'] },
                    -1,
                  ],
                },
                mine: { $eq: ['$userId', identity.userId] },
                memberOrder: {
                  $concat: [{ $cond: [{ $eq: ['$userId', identity.userId] }, '0:', '1:'] }, '$_id'],
                },
              },
            },
            {
              $setWindowFields: {
                partitionBy: '$competitionId',
                sortBy: { rankingScore: -1 },
                output: { globalRank: { $rank: {} } },
              },
            },
            {
              $setWindowFields: {
                partitionBy: '$competitionId',
                sortBy: { memberOrder: 1 },
                output: { ordinal: { $documentNumber: {} } },
              },
            },
            { $match: { ordinal: { $lte: 50 } } },
            { $unset: ['rankingScore', 'mine', 'memberOrder', 'ordinal'] },
          ],
          { session },
        )
        .toArray();
      const stats = await this.repo
        .collection('competition_members')
        .aggregate<{ _id: string; n: number; accepted: number; registered: number; top: number }>(
          [
            { $match: { competitionId: { $in: competitions.map((c) => c._id) } } },
            {
              $group: {
                _id: '$competitionId',
                n: { $sum: 1 },
                accepted: { $sum: { $cond: [{ $eq: ['$status', 'accepted'] }, 1, 0] } },
                registered: {
                  $sum: {
                    $cond: [
                      {
                        $or: [{ $eq: ['$status', 'accepted'] }, { $eq: ['$stakesRetained', true] }],
                      },
                      1,
                      0,
                    ],
                  },
                },
                top: {
                  $max: {
                    $cond: [
                      {
                        $or: [{ $eq: ['$status', 'accepted'] }, { $eq: ['$stakesRetained', true] }],
                      },
                      { $ifNull: ['$final.score', '$score'] },
                      0,
                    ],
                  },
                },
              },
            },
          ],
          { session },
        )
        .toArray();
      const names = await this.repo.connection
        .collection<{ _id: Types.ObjectId; displayName: string }>('auth_users')
        .find(
          {
            _id: {
              $in: [
                ...new Set([
                  ...competitions.flatMap((c) => [c.creator, ...c.winners]),
                  ...members.map((m) => m.userId),
                ]),
              ].map((id) => new Types.ObjectId(id)),
            },
          },
          { session, projection: { displayName: 1 } },
        )
        .toArray();
      const name = (id: string) =>
        names.find((u) => u._id.toString() === id)?.displayName ?? 'Researcher';
      return {
        items: competitions.map((c) => {
          const rows = members.filter((m) => m.competitionId === c._id),
            mine = rows.find((m) => m.userId === identity.userId)!;
          const accepted = rows.filter((m) => m.status === 'accepted'),
            finalized = c.state === 'completed' || c.state === 'cancelled';
          const logicalState = finalized
            ? c.state
            : now < c.startsAt
              ? 'scheduled'
              : (stats.find((s) => s._id === c._id)?.accepted ?? accepted.length) < 2 &&
                  c.mode !== 'high-stakes'
                ? 'cancelled'
                : now >= c.endsAt || (c.type === 'race' && accepted.some((m) => m.targetAchievedAt))
                  ? 'completed'
                  : 'active';
          const standings = ranked(
            rows.map((m) => ({
              userId: m.userId,
              score: logicalState === 'scheduled' ? 0 : (m.final?.score ?? m.score),
              eligible:
                m.final?.eligible ?? (registeredMember(c, m) && logicalState !== 'cancelled'),
            })),
            logicalState !== 'scheduled',
          );
          const own = standings.find((m) => m.userId === identity.userId)!,
            visible = !!mine.acceptedAt || c.creator === identity.userId;
          return {
            ...this.publicRules(c),
            creatorName: name(c.creator),
            state: logicalState,
            persistedState: c.state,
            finalized: finalized && (!c.rewardPolicy || c.rewardSettlement?.phase === 'complete'),
            settlementPending:
              logicalState !== c.state ||
              (!!c.rewardSettlement && c.rewardSettlement.phase !== 'complete'),
            participantCount: stats.find((s) => s._id === c._id)?.n ?? rows.length,
            invitationCount: Math.max(
              0,
              (stats.find((s) => s._id === c._id)?.n ?? rows.length) - 1,
            ),
            acceptedCount: stats.find((s) => s._id === c._id)?.accepted ?? accepted.length,
            rankedCount:
              visible && !['scheduled', 'cancelled'].includes(logicalState)
                ? (stats.find((s) => s._id === c._id)?.registered ?? 0)
                : 0,
            currentUser: {
              status: mine.status,
              score: own.score,
              rank:
                own.eligible && logicalState !== 'scheduled'
                  ? (mine.final?.rank ?? mine.globalRank ?? own.rank)
                  : null,
              rewardResult: mine.rewardResult,
            },
            leadingScore:
              visible && logicalState !== 'scheduled'
                ? (stats.find((s) => s._id === c._id)?.top ?? 0)
                : null,
            winnerNames: finalized && visible ? c.winners.map(name) : [],
            permittedActions: {
              edit: c.creator === identity.userId && logicalState === 'scheduled',
              invite: c.creator === identity.userId && logicalState === 'scheduled',
              accept:
                mine.status === 'invited' &&
                mine.version === c.version &&
                logicalState === 'scheduled',
              decline:
                mine.status === 'invited' &&
                mine.version === c.version &&
                logicalState === 'scheduled',
              withdraw:
                mine.status === 'accepted' && ['scheduled', 'active'].includes(logicalState),
            },
          };
        }),
        pagination: pageInfo(query.page, query.pageSize, result?.count[0]?.total ?? 0),
      };
    });
  }
  async summary(identity: AuthenticatedIdentity) {
    const now = this.repo.clock.now();
    const [row] = await this.repo
      .collection('competition_members')
      .aggregate<{ active: number; upcoming: number; victories: number }>([
        { $match: { userId: identity.userId } },
        {
          $lookup: {
            from: 'competitions',
            localField: 'competitionId',
            foreignField: '_id',
            as: 'c',
          },
        },
        { $unwind: '$c' },
        {
          $group: {
            _id: null,
            active: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $eq: ['$status', 'accepted'] },
                      { $in: ['$c.state', ['scheduled', 'active']] },
                      { $lte: ['$c.startsAt', now] },
                      { $gt: ['$c.endsAt', now] },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
            upcoming: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $eq: ['$status', 'accepted'] },
                      { $eq: ['$c.state', 'scheduled'] },
                      { $gt: ['$c.startsAt', now] },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
            victories: {
              $sum: {
                $cond: [
                  { $and: [{ $eq: ['$c.state', 'completed'] }, { $eq: ['$final.winner', true] }] },
                  1,
                  0,
                ],
              },
            },
          },
        },
        { $project: { _id: 0, active: 1, upcoming: 1, victories: 1 } },
      ])
      .toArray();
    return row ?? { active: 0, upcoming: 0, victories: 0 };
  }
  async reconcile(identity: AuthenticatedIdentity, id: string) {
    await this.repo.write(identity, async (session) => {
      await this.member(id, identity.userId, session);
      await this.repo.fenceParticipants(id, session);
      await this.settle(await this.record(id, session), session);
    });
    return this.detail(identity, id);
  }
  async process(id: string) {
    return this.repo.read(async (session) => {
      await this.repo.fenceParticipants(id, session);
      return this.settle(await this.record(id, session), session);
    });
  }
  private async settle(c: Competition, session: ClientSession) {
    if (c.rewardPolicy)
      return settleRewardCompetition(
        this.repo,
        this.notifications,
        c,
        session,
        this.calendar.timezone,
        (...args) => this.finalScores(...args),
      );
    if (c.state === 'completed' || c.state === 'cancelled') return c;
    const now = this.repo.clock.now();
    if (now < c.startsAt) return c;
    let rows = await this.members(c._id, session);
    if (rows.filter((m) => m.status === 'accepted').length < 2)
      return this.finish(
        c,
        session,
        'cancelled',
        c.state === 'scheduled' ? 'insufficient-at-start' : 'insufficient-remaining-participants',
        c.state === 'scheduled' ? c.startsAt : now,
      );
    if (c.state === 'scheduled') {
      await this.repo
        .collection('competitions')
        .updateOne({ _id: c._id }, { $set: { state: 'active' } }, { session });
      c = { ...c, state: 'active' };
      for (const m of rows.filter((m) => m.status === 'accepted'))
        await this.notifications.emit(
          session,
          m.userId,
          c.creator,
          'competition-started',
          c._id,
          c.version,
          'Competition started',
        );
    }
    rows = rows.filter((m) => m.status === 'accepted');
    const first = rows
      .map((m) => m.targetAchievedAt)
      .filter((at): at is Date => !!at)
      .sort((a, b) => a.getTime() - b.getTime())[0];
    if (c.type === 'race' && first && now > first && (!c.lastEvidenceAt || now > c.lastEvidenceAt))
      return this.finish(c, session, 'completed', 'target-reached', first);
    if (now >= c.endsAt)
      return this.finish(
        c,
        session,
        'completed',
        c.type === 'race' ? 'deadline-without-target' : 'deadline',
        c.endsAt,
      );
    return c;
  }
  private async finish(
    c: Competition,
    session: ClientSession,
    state: 'completed' | 'cancelled',
    reason: string,
    at: Date,
  ) {
    if (c.rewardPolicy)
      return settleRewardCompetition(
        this.repo,
        this.notifications,
        c,
        session,
        this.calendar.timezone,
        (...args) => this.finalScores(...args),
        { state, reason, at },
      );
    const rows = await this.members(c._id, session),
      inclusive = reason === 'target-reached';
    const scores = await this.finalScores(c, at, inclusive, session);
    const ranking = ranked(
      rows.map((m) => ({
        userId: m.userId,
        score: scores.get(m.userId) ?? 0,
        eligible: state === 'completed' && m.status === 'accepted',
      })),
    );
    const winnerIds =
      state === 'completed' &&
      ((c.type === 'race' && reason === 'target-reached') ||
        (c.type === 'challenge' && ranking.some((r) => r.eligible && r.score > 0)))
        ? ranking
            .filter(
              (r) =>
                r.eligible &&
                (c.type === 'race'
                  ? rows.find((m) => m.userId === r.userId)?.targetAchievedAt?.getTime() ===
                    at.getTime()
                  : r.rank === 1),
            )
            .map((r) => r.userId)
        : [];
    for (const row of ranking)
      await this.repo.collection('competition_members').updateOne(
        { _id: c._id + ':' + row.userId },
        {
          $set: {
            final: {
              score: row.score,
              rank: row.rank,
              winner: winnerIds.includes(row.userId),
              eligible: row.eligible,
            },
          },
        },
        { session },
      );
    await this.repo.collection('competitions').updateOne(
      { _id: c._id, state: { $in: ['scheduled', 'active'] } },
      {
        $set: {
          state,
          completedAt: at,
          reason,
          winners: winnerIds,
          updatedAt: this.repo.clock.now(),
        },
      },
      { session },
    );
    for (const member of rows.filter((m) => m.acceptedAt || m.userId === c.creator))
      await this.notifications.emit(
        session,
        member.userId,
        c.creator,
        'competition-completed',
        c._id,
        c.version,
        state === 'cancelled' ? 'Competition cancelled' : 'Competition completed',
      );
    return { ...c, state, completedAt: at, reason, winners: winnerIds };
  }
  private async finalScores(
    c: Competition,
    at: Date,
    inclusive: boolean,
    session: ClientSession,
    ids?: string[],
  ) {
    const filter = {
      competitionId: c._id,
      kind: 'event',
      ...(ids ? { userId: { $in: ids } } : {}),
      at: { [inclusive ? '$lte' : '$lt']: at },
    };
    if (c.metric === 'streak') {
      const days = await this.repo
        .collection('social_activity_evidence')
        .aggregate<{ _id: { userId: string; date: string } }>(
          [
            { $match: filter },
            {
              $group: {
                _id: {
                  userId: '$userId',
                  date: {
                    $dateToString: { date: '$at', format: '%Y-%m-%d', timezone: c.timezone },
                  },
                },
              },
            },
          ],
          { session },
        )
        .toArray();
      const result = new Map<string, number>();
      for (const userId of ids ?? (await this.members(c._id, session)).map((m) => m.userId))
        result.set(
          userId,
          longestRun(days.filter((d) => d._id.userId === userId).map((d) => d._id.date)),
        );
      return result;
    }
    const sums = await this.repo
      .collection('social_activity_evidence')
      .aggregate<{ _id: string; value: number }>(
        [{ $match: filter }, { $group: { _id: '$userId', value: { $sum: '$value' } } }],
        { session },
      )
      .toArray();
    return new Map(sums.map((r) => [r._id, r.value]));
  }
}
