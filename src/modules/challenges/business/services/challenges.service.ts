import { AuthSettings } from '../../../../auth/auth-settings';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Types, type mongo } from 'mongoose';
import { ApplicationClock } from '../../../../common/application-clock';
import { ResearchWriteService } from '../../../../database/research-write.service';
import {
  requireResearchPermissions,
  type ResearchContext,
} from '../../../../database/research-scope';
import { WorkspacePermission as Permission } from '../../../workspaces/business/permissions';
import { ChallengesRepository } from '../../persistence/repositories/challenges.repository';
import type {
  PersonalChallenge,
  RewardLedgerRecord,
} from '../../persistence/interfaces/challenge.interface';
import type {
  ChallengeFieldsDto,
  ChallengePageQuery,
  CreateChallengeDto,
  ManualChallengeProgressDto,
} from '../../api/dtos/challenge.dto';
import {
  CHALLENGE_POLICY_VERSION,
  CHALLENGE_TEMPLATES,
  CHALLENGE_THRESHOLDS,
  challengeEligibility,
  challengePeriod,
  challengeStatus,
  manualChallengeFields,
} from './challenge-policy';
import { challengeOwner, trackChallenges } from './challenge-tracking';
import { publishChallengeCompletion } from './challenge-completion';
import { reconcileRewards } from './challenge-rewards';
import { accountingSummary, grossEarnedXp } from './reward-accounting';
export const CHALLENGE_READ = [
  Permission.PROGRESS_READ,
  Permission.PLAN_READ,
  Permission.FOCUS_READ,
  Permission.GOAL_READ,
  Permission.ROADMAP_READ,
];
@Injectable()
export class ChallengesService {
  constructor(
    private readonly repository: ChallengesRepository,
    private readonly writes: ResearchWriteService,
    private readonly clock: ApplicationClock,
    private readonly settings: AuthSettings,
  ) {}
  policy() {
    return {
      version: CHALLENGE_POLICY_VERSION,
      thresholds: CHALLENGE_THRESHOLDS,
      templates: CHALLENGE_TEMPLATES,
      timezone: this.clock.timezone,
      maxPeriodDays: 366,
      maxActive: 20,
      rewardsIssued: true,
    };
  }
  private view(row: PersonalChallenge) {
    const {
      _id,
      workspaceId: _workspace,
      userId: _user,
      requestId: _request,
      startAt: _start,
      endAt: _end,
      evidenceDigest: _digest,
      ...safe
    } = row;
    return {
      ...safe,
      ...(row.metric === 'manual'
        ? {
            manualMode: row.manualMode ?? 'simple',
            manualUnit: row.manualUnit ?? '',
            manualLegacy: !row.manualMode,
          }
        : {}),
      id: _id,
      earnedFreezes:
        !row.restored && row.completionEvidence?.distribution === 'issued'
          ? row.prospectiveFreezes
          : 0,
      status: challengeStatus(row, this.clock.now()),
      locked: row.prospectiveFreezes > 0 && this.clock.now() >= row.startAt,
      nextThreshold: challengeEligibility(row.metric, row.target).nextThreshold,
    };
  }
  async list(query: ChallengePageQuery, context: ResearchContext) {
    requireResearchPermissions(context, CHALLENGE_READ);
    const now = this.clock.now(),
      owner = challengeOwner(context);
    const status: mongo.Filter<PersonalChallenge> =
      query.tab === 'active'
        ? { status: { $in: ['active', 'upcoming'] }, endAt: { $gt: now } }
        : {
            $or: [
              { status: { $in: ['completed', 'cancelled', 'expired'] } },
              { endAt: { $lte: now } },
            ],
          };
    const filter = { ...owner, ...status };
    const total = await this.repository.records.countDocuments(filter);
    const totalPages = Math.ceil(total / query.pageSize),
      page = Math.min(query.page, Math.max(1, totalPages));
    const rows = await this.repository.records
      .find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * query.pageSize)
      .limit(query.pageSize)
      .toArray();
    return {
      items: rows.map((r) => this.view(r)),
      pagination: {
        page,
        pageSize: query.pageSize,
        total,
        totalPages,
        hasPrevious: page > 1,
        hasNext: page < totalPages,
      },
    };
  }
  private fields(input: ChallengeFieldsDto, prior?: PersonalChallenge) {
    if (!input.title.trim()) throw new BadRequestException('Challenge title is required.');
    const manual = manualChallengeFields(input, prior);
    return {
      title: input.title.trim(),
      description: input.description?.trim() ?? '',
      personalReward: input.personalReward?.trim() ?? '',
      metric: input.metric,
      ...manual,
      startDate: input.startDate,
      deadline: input.deadline,
      timezone: this.clock.timezone,
      ...challengePeriod(input.startDate, input.deadline, this.clock.timezone),
    };
  }
  async create(input: CreateChallengeDto, context: ResearchContext) {
    const fields = this.fields(input),
      owner = challengeOwner(context);
    if (fields.endAt <= this.clock.now())
      throw new BadRequestException('Choose a deadline that has not passed.');
    return this.writes.run(
      context,
      [Permission.PLAN_UPDATE, ...CHALLENGE_READ],
      async (session) => {
        const duplicate = await this.repository.records.findOne(
          { ...owner, requestId: input.requestId },
          { session },
        );
        if (duplicate) return this.view(duplicate);
        if (
          (await this.repository.records.countDocuments(
            { ...owner, status: { $in: ['upcoming', 'active'] } },
            { session },
          )) >= 20
        )
          throw new ConflictException('Keep at most 20 open challenges.');
        const eligibility = challengeEligibility(fields.metric, fields.target),
          now = this.clock.now();
        if (
          eligibility.prospectiveFreezes &&
          (await this.repository.connection.collection('personal_challenge_credits').findOne(
            {
              ...owner,
              kind: 'reservation',
              metric: fields.metric,
              status: { $ne: 'cancelled' },
              startAt: { $lt: fields.endAt },
              endAt: { $gt: fields.startAt },
            },
            { session },
          ))
        )
          throw new ConflictException(
            'A reward-eligible challenge already covers this metric and period.',
          );
        const row: PersonalChallenge = {
          _id: new Types.ObjectId().toHexString(),
          ...owner,
          requestId: input.requestId,
          editVersion: randomUUID(),
          ...fields,
          status: now < fields.startAt ? 'upcoming' : 'active',
          progress: 0,
          policyVersion: eligibility.policyVersion,
          tier: eligibility.tier,
          prospectiveFreezes: eligibility.prospectiveFreezes,
          restored: false,
          createdAt: now,
          updatedAt: now,
          completedAt: null,
          cancelledAt: null,
          evidenceCount: 0,
          evidenceDigest: '',
          completionEvidence: null,
        };
        await this.repository.records.insertOne(row, { session });
        if (row.prospectiveFreezes)
          await this.repository.connection.collection('personal_challenge_credits').insertOne(
            {
              ...owner,
              kind: 'reservation',
              challengeId: row._id,
              sourceId: 'reservation',
              metric: row.metric,
              startAt: row.startAt,
              endAt: row.endAt,
              status: row.status,
              policyVersion: row.policyVersion,
              tier: row.tier,
              prospectiveFreezes: row.prospectiveFreezes,
            },
            { session },
          );
        await trackChallenges(this.repository.connection, session, context, now, undefined, true);
        return this.view(
          (await this.repository.records.findOne({ ...owner, _id: row._id }, { session }))!,
        );
      },
    );
  }
  async mutate(
    id: string,
    action: 'edit' | 'cancel' | 'complete',
    input: ChallengeFieldsDto | null,
    version: string | undefined,
    context: ResearchContext,
  ) {
    if (!/^[a-f0-9]{24}$/.test(id)) throw new NotFoundException('Challenge not found.');
    const owner = challengeOwner(context);
    return this.writes.run(
      context,
      [Permission.PLAN_UPDATE, ...CHALLENGE_READ],
      async (session) => {
        const row = await this.repository.records.findOne({ ...owner, _id: id }, { session });
        if (!row) throw new NotFoundException('Challenge not found.');
        if (!version || version.replace(/^"|"$/g, '') !== row.editVersion)
          throw new ConflictException(
            'This challenge changed. Close and reopen it before trying again.',
          );
        const now = this.clock.now(),
          status = challengeStatus(row, now);
        if (!['active', 'upcoming'].includes(status) || row.restored)
          throw new ConflictException('This challenge is part of your history.');
        if (action === 'cancel') {
          row.status = 'cancelled';
          row.cancelledAt = now;
        } else if (action === 'complete') {
          if (row.metric !== 'manual' || status !== 'active')
            throw new BadRequestException(
              'Only active manual challenges can be completed explicitly.',
            );
          if (row.manualMode === 'measurable' && row.progress < row.target)
            throw new ConflictException('Reach the target before completing this challenge.');
          row.status = 'completed';
          row.completedAt = now;
          row.progress = row.target;
          row.completionEvidence = {
            policyVersion: row.policyVersion,
            target: row.target,
            progress: row.target,
            evidenceCount: 0,
            evidenceDigest: '',
            prospectiveFreezes: 0,
            distribution: 'deferred',
          };
        } else {
          const next = this.fields(input!, row);
          const changed =
            next.metric !== row.metric ||
            next.target !== row.target ||
            next.startDate !== row.startDate ||
            next.deadline !== row.deadline ||
            (next.manualMode ?? 'simple') !== (row.manualMode ?? 'simple') ||
            (next.manualUnit ?? '') !== (row.manualUnit ?? '');
          if (row.prospectiveFreezes > 0 && now >= row.startAt && changed)
            throw new ConflictException('Metric, target and dates are locked after activation.');
          if (next.endAt <= now)
            throw new BadRequestException('Choose a deadline that has not passed.');
          const eligibility = changed
            ? challengeEligibility(next.metric, next.target)
            : {
                tier: row.tier,
                prospectiveFreezes: row.prospectiveFreezes,
                policyVersion: row.policyVersion,
              };
          if (
            changed &&
            now >= row.startAt &&
            !row.prospectiveFreezes &&
            eligibility.prospectiveFreezes
          )
            throw new ConflictException(
              'Create a separate eligible challenge instead of upgrading an active Personal challenge.',
            );
          if (
            eligibility.prospectiveFreezes &&
            (await this.repository.connection.collection('personal_challenge_credits').findOne(
              {
                ...owner,
                kind: 'reservation',
                challengeId: { $ne: id },
                metric: next.metric,
                status: { $ne: 'cancelled' },
                startAt: { $lt: next.endAt },
                endAt: { $gt: next.startAt },
              },
              { session },
            ))
          )
            throw new ConflictException('An eligible challenge overlaps this metric and period.');
          if (changed) {
            await this.repository.connection
              .collection('personal_challenge_credits')
              .deleteMany(
                { ...owner, challengeId: id, kind: { $ne: 'manual-progress' } },
                { session },
              );
            row.progress = 0;
            row.evidenceCount = 0;
            row.evidenceDigest = '';
          }
          Object.assign(row, next, {
            manualMode: next.manualMode,
            manualUnit: next.manualUnit,
            tier: eligibility.tier,
            prospectiveFreezes: eligibility.prospectiveFreezes,
            policyVersion: eligibility.policyVersion,
          });
        }
        row.editVersion = randomUUID();
        row.updatedAt = now;
        await this.repository.connection.collection('personal_challenge_credits').updateOne(
          { ...owner, challengeId: id, sourceId: 'reservation' },
          {
            $set: {
              status: row.prospectiveFreezes ? row.status : 'cancelled',
              metric: row.metric,
              startAt: row.startAt,
              endAt: row.endAt,
              policyVersion: row.policyVersion,
              prospectiveFreezes: row.prospectiveFreezes,
            },
          },
          { session },
        );
        if (row.prospectiveFreezes && action === 'edit')
          await this.repository.connection.collection('personal_challenge_credits').updateOne(
            { ...owner, challengeId: id, sourceId: 'reservation' },
            {
              $setOnInsert: {
                ...owner,
                challengeId: id,
                sourceId: 'reservation',
                kind: 'reservation',
              },
              $set: {
                status: row.status,
                metric: row.metric,
                startAt: row.startAt,
                endAt: row.endAt,
                policyVersion: row.policyVersion,
                prospectiveFreezes: row.prospectiveFreezes,
              },
            },
            { session, upsert: true },
          );
        await this.repository.records.replaceOne({ ...owner, _id: id }, row, { session });
        if (action === 'complete')
          await publishChallengeCompletion(this.repository.connection, session, context, row, now);
        await trackChallenges(this.repository.connection, session, context, now, undefined, true);
        return this.view(
          (await this.repository.records.findOne({ ...owner, _id: id }, { session }))!,
        );
      },
    );
  }
  async reconcile(context: ResearchContext) {
    return this.writes.run(
      context,
      [Permission.PLAN_UPDATE, ...CHALLENGE_READ],
      async (session) => {
        await trackChallenges(this.repository.connection, session, context, this.clock.now());
        await reconcileRewards(
          this.repository.connection,
          session,
          context,
          this.clock.now(),
          this.clock.timezone,
          this.settings.value.notifications,
        );
        return { synchronized: true };
      },
      { challengePresentation: false },
    );
  }
  async updateProgress(
    id: string,
    input: ManualChallengeProgressDto,
    version: string | undefined,
    context: ResearchContext,
  ) {
    const owner = challengeOwner(context);
    return this.writes.run(
      context,
      [Permission.PLAN_UPDATE, ...CHALLENGE_READ],
      async (session) => {
        const row = await this.repository.records.findOne({ ...owner, _id: id }, { session });
        if (!row) throw new NotFoundException('Challenge not found.');
        if (!version || version.replace(/^"|"$/g, '') !== row.editVersion)
          throw new ConflictException(
            'This challenge changed. Close and reopen it before trying again.',
          );
        if (
          row.metric !== 'manual' ||
          row.manualMode !== 'measurable' ||
          row.restored ||
          challengeStatus(row, this.clock.now()) !== 'active'
        )
          throw new BadRequestException(
            'Only active measurable manual challenges support progress updates.',
          );
        if (!Number.isFinite(input.progress) || input.progress < 0 || input.progress > row.target)
          throw new BadRequestException('Progress must be between zero and the target.');
        await this.repository.connection.collection('personal_challenge_credits').insertOne(
          {
            ...owner,
            challengeId: id,
            sourceId: 'manual:' + input.requestId,
            kind: 'manual-progress',
            from: row.progress,
            to: input.progress,
            unit: row.manualUnit,
            occurredAt: this.clock.now(),
          },
          { session },
        );
        row.progress = input.progress;
        row.updatedAt = this.clock.now();
        row.editVersion = randomUUID();
        await this.repository.records.replaceOne({ ...owner, _id: id }, row, { session });
        return this.view(row);
      },
    );
  }
  async rewards(query: ChallengePageQuery, context: ResearchContext) {
    return this.writes.run(
      context,
      CHALLENGE_READ,
      async (session) => {
        await trackChallenges(this.repository.connection, session, context, this.clock.now());
        const state = await reconcileRewards(
          this.repository.connection,
          session,
          context,
          this.clock.now(),
          this.clock.timezone,
          this.settings.value.notifications,
        );
        const records = this.repository.connection.collection<RewardLedgerRecord>(
            'personal_challenge_credits',
          ),
          filter = {
            ...challengeOwner(context),
            kind: {
              $in: ['reward-grant' as const, 'freeze-consumption' as const, 'penalty' as const],
            },
          };
        const total = await records.countDocuments(filter, { session }),
          totalPages = Math.ceil(total / query.pageSize),
          page = Math.min(query.page, Math.max(1, totalPages));
        const rows = await records
          .find(filter, { session })
          .sort({ at: -1, _id: -1 })
          .skip((page - 1) * query.pageSize)
          .limit(query.pageSize)
          .toArray();
        const competitionIds = rows
          .filter((r) => r.challengeId.startsWith('competition:'))
          .map((r) => r.challengeId.slice(12));
        const competitions = competitionIds.length
          ? await this.repository.connection
              .collection<{ _id: string; title: string }>('competitions')
              .find({ _id: { $in: competitionIds } }, { session, projection: { title: 1 } })
              .toArray()
          : [];
        const accounting = await accountingSummary(
          this.repository.connection,
          session,
          context,
          await grossEarnedXp(this.repository.connection, session, context),
        );
        return {
          pendingPenaltyXp: accounting.pendingPenaltyXp,
          balance: state.balance,
          reconciliationPending: state.pending,
          items: rows.map((r) => ({
            id: r._id.toString(),
            rewardType: r.rewardType ?? (r.kind === 'penalty' ? 'xp' : 'streak_freeze'),
            amount: r.amount ?? 0,
            at: r.at,
            date: r.date ?? null,
            source: r.challengeId.startsWith('competition:')
              ? (competitions.find((c) => c._id === r.challengeId.slice(12))?.title ??
                (r.title?.trim() || 'Unavailable competition'))
              : (r.title ?? 'Streak protection'),
            remainingXp: r.remainingXp ?? 0,
            paidXp: r.paidXp ?? 0,
            paidFreeze: r.paidFreeze ?? 0,
            kind: r.kind,
          })),
          pagination: {
            page,
            pageSize: query.pageSize,
            total,
            totalPages,
            hasPrevious: page > 1,
            hasNext: page < totalPages,
          },
        };
      },
      { challengePresentation: false },
    );
  }
  async rewardPayments(id: string, query: ChallengePageQuery, context: ResearchContext) {
    if (!Types.ObjectId.isValid(id)) throw new NotFoundException();
    return this.writes.run(
      context,
      CHALLENGE_READ,
      async (session) => {
        const records = this.repository.connection.collection<RewardLedgerRecord>(
            'personal_challenge_credits',
          ),
          owner = challengeOwner(context),
          parent = await records.findOne(
            { ...owner, _id: new Types.ObjectId(id), kind: 'penalty' },
            { session },
          );
        if (!parent) throw new NotFoundException();
        const filter = {
            ...owner,
            challengeId: parent.challengeId,
            kind: { $in: ['freeze-forfeiture' as const, 'xp-deduction' as const] },
          },
          total = await records.countDocuments(filter, { session }),
          totalPages = Math.ceil(total / query.pageSize),
          page = Math.min(query.page, Math.max(1, totalPages));
        const rows = await records
          .find(filter, { session })
          .sort({ at: -1, _id: -1 })
          .skip((page - 1) * query.pageSize)
          .limit(query.pageSize)
          .toArray();
        return {
          items: rows.map((r) => ({
            id: String(r._id),
            at: r.at,
            amount: r.amount ?? 0,
            rewardType: r.rewardType ?? (r.kind === 'xp-deduction' ? 'xp' : 'streak_freeze'),
          })),
          pagination: {
            page,
            pageSize: query.pageSize,
            total,
            totalPages,
            hasPrevious: page > 1,
            hasNext: page < totalPages,
          },
        };
      },
      { challengePresentation: false },
    );
  }
}
