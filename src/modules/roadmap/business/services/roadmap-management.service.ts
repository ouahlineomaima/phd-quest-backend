import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection, Types } from 'mongoose';
import type { ClientSession } from 'mongoose';
import { randomUUID } from 'node:crypto';
import { ResearchWriteService } from '../../../../database/research-write.service';
import { ResearchPreviewService } from '../../../../database/research-preview.service';
import { researchFilter, requireResearchScope } from '../../../../database/research-scope';
import type { ResearchContext } from '../../../../database/research-scope';
import { WorkspacePermission } from '../../../workspaces/business/permissions';
import { RoadmapRepository } from '../../persistence/repositories/roadmap.repository';
import { RoadmapService } from './roadmap.service';
import { RoadmapStatus } from '../../persistence/enums/roadmap.enums';
import type { RoadmapLevel } from '../../persistence/interfaces/roadmap.interface';
import type { RoadmapState } from '../../persistence/interfaces/roadmap-state.interface';
import {
  attachTopology,
  displayLevels,
  fingerprint,
  legacyTopology,
  ROADMAP_LIMITS,
  roadmapConflict,
  validateTopology,
} from './flexible-roadmap';
import { parseRoadmapCommand, destructiveRoadmapCommand } from './roadmap-command';
import type { RoadmapCommand } from './roadmap-command';
import { preparationCamp } from './preparation-camp';
import { defaultIslandStyle } from './island-style';
import { orderRoadmap } from './roadmap-ordering';
import type {
  ConfirmRoadmapCommandDto,
  RoadmapCommandDto,
  RoadmapMigrationDto,
} from '../../api/dtos/roadmap-management.dto';

export const ROADMAP_MIGRATION_PERMISSIONS = [
  WorkspacePermission.ROADMAP_UPDATE,
  WorkspacePermission.GOAL_UPDATE,
  WorkspacePermission.SKILL_UPDATE,
  WorkspacePermission.MEETING_MANAGE,
];
@Injectable()
export class RoadmapManagementService {
  constructor(
    private readonly repository: RoadmapRepository,
    private readonly roadmap: RoadmapService,
    @InjectConnection() private readonly connection: Connection,
    private readonly writes: ResearchWriteService,
    private readonly previews: ResearchPreviewService,
  ) {}
  structure(research: ResearchContext, session?: ClientSession): Promise<unknown> {
    requireResearchScope(research);
    if (!session)
      return this.connection.transaction((tx) => this.structure(research, tx), {
        readConcern: { level: 'snapshot' },
      });
    return this.view(session, research);
  }
  private async view(session: ClientSession, research: ResearchContext) {
    const state = await this.repository.state(session, research),
      levels = await this.roadmap.list(session, research);
    return {
      modelVersion: state ? 2 : 1,
      revision: await this.repository.revision(session, research),
      years:
        state?.years.map((year) => ({
          ...year,
          islandStyle: year.islandStyle ?? defaultIslandStyle(year.id),
        })) ??
        [1, 2, 3]
          .filter((year) => levels.some((level) => level.year === year))
          .map((year) => ({
            id: 'legacy-' + year,
            order: year,
            title:
              levels.find((level) => level.levelNumber === (year - 1) * 4 + 1)?.yearTitle ??
              ['Lay the foundations', 'Follow the evidence', 'Make your contribution'][year - 1],
          })),
      levels: displayLevels(levels, state),
      limits: ROADMAP_LIMITS,
      migrationRequired: !state,
      canManage: !!state,
      defenseTargetDate: state?.defenseTargetDate ?? null,
    };
  }
  private async snapshot(session: ClientSession, research: ResearchContext) {
    const rows = async (name: string) =>
      this.connection
        .collection(name)
        .find(researchFilter(research), { session })
        .sort({ _id: 1 })
        .toArray();
    return {
      levels: await this.repository.list(session, research),
      state: await this.repository.state(session, research),
      goals: await rows('goals'),
      skills: await rows('research_skills'),
      meetings: await rows('supervisor_meetings'),
    };
  }
  private async obsoleteDeadline(
    kind: 'levels' | 'defense',
    sourceId: string,
    session: ClientSession,
    research: ResearchContext,
  ) {
    const jobs = this.connection.collection('notification_reminders');
    const filter = { workspaceId: research.workspaceId, kind, sourceId };
    await jobs.updateMany(
      { ...filter, state: { $in: ['pending', 'processing'] } },
      { $set: { state: 'obsolete', leaseUntil: null, leaseToken: null } },
      { session },
    );
  }
  migrationPreview(research: ResearchContext) {
    return this.connection.transaction(
      async (session) => {
        const source = await this.snapshot(session, research),
          revision = await this.repository.revision(session, research),
          hash = fingerprint(source);
        if (source.state) validateTopology(source.levels, source.state);
        else {
          const state = legacyTopology(source.levels);
          validateTopology(
            attachTopology(source.levels, state).map((level) => ({
              ...level,
              checkpoints: level.checkpoints.map((cp) => ({
                ...cp,
                checkpointIdentity: cp.checkpointIdentity ?? randomUUID(),
              })),
            })),
            state,
          );
          for (const goal of source.goals)
            if (typeof goal.relatedRoadmapLevel === 'number') {
              const level = source.levels.find(
                (level) => level.levelNumber === goal.relatedRoadmapLevel,
              );
              if (!level || (goal.relatedRoadmapLevelId && goal.relatedRoadmapLevelId !== level.id))
                roadmapConflict(
                  'A goal level context is missing or contradictory. Resolve it explicitly before upgrading.',
                );
            }
        }
        return {
          alreadyMigrated: !!source.state,
          revision,
          fingerprint: hash,
          digest: this.previews.proof('roadmap-migration', research, hash, revision),
          inventory: {
            levels: source.levels.length,
            checkpoints: source.levels.reduce((n, l) => n + l.checkpoints.length, 0),
            goals: source.goals.length,
            skills: source.skills.length,
            meetings: source.meetings.length,
          },
          policy: 'preserve-identities-and-history',
        };
      },
      { readConcern: { level: 'snapshot' } },
    );
  }
  async migrate(input: RoadmapMigrationDto, research: ResearchContext) {
    if (input.confirmation !== 'UPGRADE ROADMAP')
      throw new BadRequestException('Explicit roadmap upgrade confirmation is required.');
    const existing = await this.migrationPreview(research);
    if (existing.alreadyMigrated)
      return { ...((await this.structure(research)) as object), migration: { noOp: true } };
    if (
      !this.previews.verify(
        'roadmap-migration',
        research,
        input.fingerprint,
        input.revision,
        input.digest,
      )
    )
      roadmapConflict('Migration proof is invalid. Generate a fresh dry-run preview.');
    return this.writes.run(research, ROADMAP_MIGRATION_PERMISSIONS, async (session) => {
      if ((await this.repository.revision(session, research)) !== input.revision + 1)
        roadmapConflict('Research changed after migration preview. Preview again.');
      const before = await this.snapshot(session, research);
      if (fingerprint(before) !== input.fingerprint)
        roadmapConflict('Migration source fingerprint changed. No data was upgraded.');
      const state = legacyTopology(before.levels),
        levels = attachTopology(before.levels, state);
      for (const level of levels) {
        const checkpoints = level.checkpoints.map((checkpoint) => ({
          ...checkpoint,
          checkpointIdentity: checkpoint.checkpointIdentity ?? randomUUID(),
        }));
        await this.connection
          .collection('roadmap_levels')
          .updateOne(
            researchFilter(research, { _id: new Types.ObjectId(level.id) }),
            { $set: { phase: level.phase, yearId: level.yearId, order: level.order, checkpoints } },
            { session },
          );
      }
      const current = await this.repository.list(session, research);
      const resolve = (alias: number, id: string, identity?: string) =>
        identity
          ? current.find(
              (level) =>
                level.levelNumber === alias &&
                level.checkpoints.some(
                  (checkpoint) =>
                    checkpoint.id === id && checkpoint.checkpointIdentity === identity,
                ),
            )?.id
          : undefined;
      for (const goal of before.goals)
        if (typeof goal.relatedRoadmapLevel === 'number') {
          const level = current.find((level) => level.levelNumber === goal.relatedRoadmapLevel);
          if (!level)
            roadmapConflict('A goal references a missing level. Inspect the migration inventory.');
          await this.connection
            .collection('goals')
            .updateOne(
              researchFilter(research, { _id: goal._id }),
              { $set: { relatedRoadmapLevelId: level.id } },
              { session },
            );
        }
      for (const skill of before.skills) {
        const associations = (skill.associations as Array<Record<string, unknown>>).map((link) => {
          if (link.sourceType !== 'roadmap_checkpoint') return link;
          const [alias, id] = String(link.sourceId).split(':'),
            levelId = resolve(Number(alias), id, link.checkpointIdentity as string | undefined);
          return levelId ? { ...link, levelId } : link;
        });
        await this.connection
          .collection('research_skills')
          .updateOne(
            researchFilter(research, { _id: skill._id }),
            { $set: { associations } },
            { session },
          );
      }
      for (const meeting of before.meetings) {
        const refs = (meeting.checkpointRefs as Array<Record<string, unknown>>).map((ref) => {
          const levelId = resolve(
            Number(ref.levelNumber),
            String(ref.checkpointId),
            ref.checkpointIdentity as string | undefined,
          );
          return levelId ? { ...ref, levelId } : ref;
        });
        await this.connection
          .collection('supervisor_meetings')
          .updateOne(
            researchFilter(research, { _id: meeting._id }),
            { $set: { checkpointRefs: refs } },
            { session },
          );
      }
      await this.repository.setState(state, session, research);
      validateTopology(current, state);
      const after = await this.snapshot(session, research);
      // Compare every original field recursively. Only additive identity/topology fields may differ.
      const originalShape = (original: unknown, updated: unknown): unknown =>
        Array.isArray(original)
          ? original.map((value, index) => originalShape(value, (updated as unknown[])[index]))
          : original &&
              typeof original === 'object' &&
              !(original instanceof Date) &&
              !(original instanceof Types.ObjectId)
            ? Object.fromEntries(
                Object.entries(original).map(([key, value]) => [
                  key,
                  originalShape(value, (updated as Record<string, unknown>)[key]),
                ]),
              )
            : updated;
      for (const key of ['levels', 'goals', 'skills', 'meetings'] as const)
        if (fingerprint(before[key]) !== fingerprint(originalShape(before[key], after[key])))
          roadmapConflict('Migration integrity comparison failed. The transaction was aborted.');
      return {
        ...(await this.view(session, research)),
        migration: { noOp: false, sourceFingerprint: input.fingerprint, integrityVerified: true },
      };
    });
  }
  async preview(input: RoadmapCommandDto, research: ResearchContext) {
    const command = parseRoadmapCommand(input.command);
    if (!destructiveRoadmapCommand(command))
      throw new BadRequestException('Only destructive changes need this preview.');
    return this.connection.transaction(
      async (session) => {
        if ((await this.repository.revision(session, research)) !== input.revision)
          roadmapConflict('Research changed. Refresh and inspect the roadmap before previewing.');
        const source = await this.snapshot(session, research);
        if (!source.state)
          roadmapConflict('Upgrade this roadmap explicitly before managing its structure.');
        validateTopology(source.levels, source.state);
        const blockers = this.deletionBlockers(command, source.levels, source.state, source);
        return {
          command,
          revision: input.revision,
          digest: this.previews.proof('roadmap-delete', research, command, input.revision),
          canConfirm: !blockers.length,
          blockers,
        };
      },
      { readConcern: { level: 'snapshot' } },
    );
  }
  execute(
    input: RoadmapCommandDto,
    research: ResearchContext,
    confirmation?: ConfirmRoadmapCommandDto,
  ) {
    const command = parseRoadmapCommand(input.command),
      destructive = destructiveRoadmapCommand(command);
    if (
      destructive &&
      (!confirmation ||
        confirmation.confirmation !== 'DELETE' ||
        !this.previews.verify(
          'roadmap-delete',
          research,
          command,
          input.revision,
          confirmation.digest,
        ))
    )
      roadmapConflict('Preview this deletion and explicitly confirm it first.');
    const permissions =
      command.type === 'revalidate-level'
        ? [WorkspacePermission.ROADMAP_UPDATE, WorkspacePermission.CHECKPOINT_VALIDATE]
        : command.type === 'validate-checkpoint'
          ? [WorkspacePermission.CHECKPOINT_VALIDATE]
          : [WorkspacePermission.ROADMAP_UPDATE];
    return this.writes.run(research, permissions, async (session) => {
      if ((await this.repository.revision(session, research)) !== input.revision + 1)
        roadmapConflict(
          'Research changed after this editor opened. Refresh and review your retained draft.',
        );
      const state = await this.repository.state(session, research);
      if (!state) roadmapConflict('Upgrade this roadmap explicitly before changing it.');
      const levels = await this.repository.list(session, research);
      validateTopology(levels, state);
      if (destructive) {
        const source = await this.snapshot(session, research),
          blockers = this.deletionBlockers(command, levels, state, source);
        if (blockers.length) roadmapConflict(blockers.join(' '));
      }
      await this.apply(command, levels, state, session, research);
      await this.repository.setState(state, session, research);
      validateTopology(await this.repository.list(session, research), state);
      return this.view(session, research);
    });
  }
  private deletionBlockers(
    command: RoadmapCommand,
    levels: RoadmapLevel[],
    state: RoadmapState,
    source: {
      goals: Array<Record<string, unknown>>;
      skills: Array<Record<string, unknown>>;
      meetings: Array<Record<string, unknown>>;
    },
  ): string[] {
    if (command.type === 'edit-checkpoints')
      return (command.deleteCheckpointIds ?? [])
        .flatMap((checkpointIdentity) =>
          this.deletionBlockers(
            { type: 'delete-checkpoint', levelId: command.levelId, checkpointIdentity },
            levels,
            state,
            source,
          ),
        )
        .filter(
          (message) =>
            !(
              command.checkpoints?.some((cp) => cp.mandatory) &&
              message === 'The last required checkpoint cannot be deleted.'
            ),
        );
    if (command.type === 'delete-year')
      return !state.years.some((year) => year.id === command.yearId)
        ? ['Year no longer exists.']
        : levels.some((level) => level.yearId === command.yearId)
          ? ['Only an empty year can be deleted.']
          : [];
    const level = levels.find((level) => level.id === command.levelId);
    if (!level) return ['Level no longer exists.'];
    const checkpoint = command.checkpointIdentity
      ? level.checkpoints.find(
          (checkpoint) => checkpoint.checkpointIdentity === command.checkpointIdentity,
        )
      : undefined;
    if (command.checkpointIdentity && !checkpoint) return ['Checkpoint no longer exists.'];
    const result: string[] = [];
    if (
      command.type === 'delete-level' &&
      (level.phase === 'preparation' || level.status !== RoadmapStatus.Locked)
    )
      result.push('Only a future research level can be deleted.');
    if (!checkpoint && level.status === RoadmapStatus.Completed)
      result.push('Completed level structure is protected.');
    const checkpoints = checkpoint ? [checkpoint] : level.checkpoints;
    if (
      checkpoints.some(
        (value) =>
          value.completed ||
          value.validatedAt ||
          (!checkpoint && (value.firstValidatedAt || value.evidence?.trim())),
      )
    )
      result.push('Evidence or validation history protects this record.');
    if (!checkpoint && checkpoints.some((value) => value.goalIds?.length))
      result.push('Unlink its goals explicitly before deletion.');
    if (checkpoint?.mandatory && level.checkpoints.filter((value) => value.mandatory).length === 1)
      result.push('The last required checkpoint cannot be deleted.');
    if (
      !checkpoint &&
      source.goals.some(
        (goal) =>
          goal.relatedRoadmapLevelId === level.id || goal.relatedRoadmapLevel === level.levelNumber,
      )
    )
      result.push('A goal still uses this level as context.');
    const matches = (alias: number, id: string, identity: unknown, levelId: unknown) =>
      (levelId === level.id && !checkpoint) ||
      ((levelId === level.id || alias === level.levelNumber) &&
        (!checkpoint || checkpoint.id === id) &&
        (!identity ||
          checkpoints.some((value) => value.id === id && value.checkpointIdentity === identity)));
    if (
      source.skills.some((skill) =>
        (skill.associations as Array<Record<string, unknown>>).some((link) => {
          const [alias, id] = String(link.sourceId).split(':');
          return (
            link.sourceType === 'roadmap_checkpoint' &&
            matches(Number(alias), id, link.checkpointIdentity, link.levelId)
          );
        }),
      )
    )
      result.push(
        'A Skill Tree association still references this record, including any unverified legacy link.',
      );
    if (
      source.meetings.some((meeting) =>
        (meeting.checkpointRefs as Array<Record<string, unknown>>).some((ref) =>
          matches(
            Number(ref.levelNumber),
            String(ref.checkpointId),
            ref.checkpointIdentity,
            ref.levelId,
          ),
        ),
      )
    )
      result.push('A meeting still references this record, including any unverified legacy link.');
    return result;
  }
  private async apply(
    command: RoadmapCommand,
    levels: RoadmapLevel[],
    state: RoadmapState,
    session: ClientSession,
    research: ResearchContext,
  ) {
    const type = command.type;
    if (type === 'set-defense-target') {
      if ((state.defenseTargetDate ?? null) !== command.targetDate) {
        state.defenseTargetDate = command.targetDate!;
        state.defenseTargetChangedAt = this.connection.base.now().toISOString();
        await this.obsoleteDeadline('defense', research.workspaceId, session, research);
      }
      return;
    }
    if (['reorder-years', 'reorder-levels', 'move-level'].includes(type)) {
      const next = orderRoadmap(levels, state, command);
      state.years = next.state.years;
      for (const level of next.levels) {
        const prior = levels.find((row) => row.id === level.id)!;
        if (
          level.order !== prior.order ||
          level.yearId !== prior.yearId ||
          level.year !== prior.year
        )
          await this.repository.update(
            level.levelNumber,
            { yearId: level.yearId, order: level.order, year: level.year },
            session,
            research,
          );
      }
      return;
    }
    if (type === 'setup') {
      if (levels.length || state.years.length) roadmapConflict('The roadmap is already set up.');
      await this.repository.insert(
        {
          ...preparationCamp(),
          phase: 'preparation',
          yearId: null,
          order: 0,
          checkpoints: preparationCamp().checkpoints.map((checkpoint) => ({
            ...checkpoint,
            checkpointIdentity: randomUUID(),
          })),
        },
        session,
        research,
      );
      return;
    }
    if (type === 'add-year') {
      if (!levels.length) roadmapConflict('Set up Preparation Camp first.');
      if (state.years.length >= ROADMAP_LIMITS.years) roadmapConflict('Year limit reached.');
      state.years.push({
        id: randomUUID(),
        title: command.title!,
        order: Math.max(0, ...state.years.map((year) => year.order)) + 1,
        ...(command.islandStyle ? { islandStyle: command.islandStyle } : {}),
      });
      return;
    }
    const year = state.years.find((year) => year.id === command.yearId);
    if (['rename-year', 'delete-year', 'add-level'].includes(type) && !year)
      throw new NotFoundException('Year not found.');
    if (type === 'rename-year') {
      year!.title = command.title!;
      if (command.islandStyle) year!.islandStyle = command.islandStyle;
      return;
    }
    if (type === 'delete-year') {
      state.years = state.years.filter((year) => year.id !== command.yearId);
      return;
    }
    if (type === 'add-level') {
      if (levels.length >= ROADMAP_LIMITS.levels + 1)
        roadmapConflict('Research level limit reached.');
      if (
        levels.some(
          (level) =>
            level.phase === 'research' &&
            state.years.find((value) => value.id === level.yearId)!.order > year!.order &&
            level.status !== RoadmapStatus.Locked,
        )
      )
        roadmapConflict(
          'Appending here would insert unfinished work before existing research progress. Choose the current or a later year.',
        );
      const activate =
        !levels.some((level) => level.status === RoadmapStatus.Current) &&
        levels.every((level) => level.status === RoadmapStatus.Completed);
      if (activate && !command.activate)
        roadmapConflict('Confirm activation of the first new level after the completed journey.');
      await this.repository.insert(
        {
          levelNumber: state.nextLevelNumber++,
          year: year!.order,
          phase: 'research',
          yearId: year!.id,
          order:
            Math.max(
              0,
              ...levels.filter((level) => level.yearId === year!.id).map((level) => level.order!),
            ) + 1,
          title: command.title!,
          description: command.description ?? '',
          ...(command.targetDate !== undefined
            ? { targetDate: command.targetDate, targetDateChangedAt: this.connection.base.now() }
            : {}),
          objectives: [],
          checkpoints: [],
          status: activate ? RoadmapStatus.Current : RoadmapStatus.Locked,
          completedAt: null,
        },
        session,
        research,
      );
      return;
    }
    const level = levels.find((level) => level.id === command.levelId);
    if (!level) throw new NotFoundException('Level not found in this workspace.');
    const priorCheckpoints = [...level.checkpoints];
    if (type === 'delete-level') {
      await this.obsoleteDeadline('levels', level.id!, session, research);
      await this.repository.delete(level.id!, session, research);
      return;
    }
    if (type === 'edit-level') {
      const dateChanged =
        command.targetDate !== undefined && (level.targetDate ?? null) !== command.targetDate;
      await this.repository.update(
        level.levelNumber,
        {
          title: command.title!,
          description: command.description ?? level.description,
          ...(command.objectives !== undefined ? { objectives: command.objectives } : {}),
          ...(dateChanged
            ? { targetDate: command.targetDate, targetDateChangedAt: this.connection.base.now() }
            : {}),
        },
        session,
        research,
      );
      if (dateChanged) await this.obsoleteDeadline('levels', level.id!, session, research);
      return;
    }
    if (type === 'complete-level') {
      if (!command.confirm)
        throw new BadRequestException('Explicit completion confirmation is required.');
      await this.roadmap.completeInside(level.levelNumber, session, research);
      await this.obsoleteDeadline('levels', level.id!, session, research);
      return;
    }
    if (type === 'revalidate-level') {
      if (!command.confirm)
        throw new BadRequestException('Explicit revalidation confirmation is required.');
      await this.roadmap.revalidateInside(level.levelNumber, session, research);
      return;
    }
    if (type === 'edit-checkpoints') {
      const deleted = new Set(command.deleteCheckpointIds);
      const existing = new Map(level.checkpoints.map((cp) => [cp.checkpointIdentity!, cp]));
      const kept = new Set(command.checkpoints!.map((cp) => cp.checkpointIdentity).filter(Boolean));
      if (
        [...deleted].some((id) => !existing.has(id) || kept.has(id)) ||
        [...existing.keys()].some((id) => !kept.has(id) && !deleted.has(id))
      )
        roadmapConflict('Checkpoint membership changed. Refresh before saving this draft.');
      const checkpoints = command.checkpoints!.map((definition) => {
        const old = definition.checkpointIdentity
          ? existing.get(definition.checkpointIdentity)
          : undefined;
        if (definition.checkpointIdentity && !old)
          roadmapConflict('A checkpoint no longer exists in this level.');
        const identity = old?.checkpointIdentity ?? randomUUID();
        return {
          ...(old ?? {
            id: 'checkpoint-' + identity,
            checkpointIdentity: identity,
            completed: false,
            validatedAt: null,
            firstValidatedAt: null,
            evidence: '',
            goalIds: [],
          }),
          title: definition.title,
          description: definition.description,
          mandatory: definition.mandatory,
        };
      });
      if (level.checkpoints.some((cp) => cp.mandatory) && !checkpoints.some((cp) => cp.mandatory))
        roadmapConflict('Keep at least one required checkpoint.');
      await this.repository.update(
        level.levelNumber,
        {
          checkpoints,
          ...this.preservedCheckpointHistory(level, command.deleteCheckpointIds!),
          ...this.roadmap.historicalValidationChanges(level, checkpoints),
        },
        session,
        research,
      );
      return;
    }
    if (type === 'add-checkpoint') {
      if (level.checkpoints.length >= ROADMAP_LIMITS.checkpoints)
        roadmapConflict('Checkpoint limit reached.');
      const identity = randomUUID();
      level.checkpoints.push({
        id: 'checkpoint-' + identity,
        checkpointIdentity: identity,
        title: command.title!,
        description: command.description ?? '',
        mandatory: command.mandatory!,
        completed: false,
        validatedAt: null,
        firstValidatedAt: null,
        evidence: '',
        goalIds: [],
      });
    } else {
      const checkpoint = level.checkpoints.find(
        (value) => value.checkpointIdentity === command.checkpointIdentity,
      );
      if (!checkpoint) throw new NotFoundException('Checkpoint not found.');
      if (type === 'save-evidence') {
        const index = level.checkpoints.indexOf(checkpoint);
        await this.repository.update(
          level.levelNumber,
          { ['checkpoints.' + index + '.evidence']: command.evidence! },
          session,
          research,
        );
        return;
      }
      if (type === 'link-goals') {
        await this.roadmap.linkGoalsInside(
          level.levelNumber,
          checkpoint.id,
          command.goalIds!,
          session,
          research,
        );
        return;
      }
      if (type === 'validate-checkpoint') {
        await this.roadmap.checkpointInside(
          level.levelNumber,
          checkpoint.id,
          { completed: command.completed!, evidence: command.evidence },
          session,
          research,
        );
        return;
      }
      if (type === 'edit-checkpoint') {
        if (
          checkpoint.mandatory &&
          !command.mandatory &&
          level.checkpoints.filter((value) => value.mandatory).length === 1
        )
          roadmapConflict('The last required checkpoint cannot be demoted.');
        Object.assign(checkpoint, {
          title: command.title!,
          description: command.description!,
          mandatory: command.mandatory!,
        });
      } else if (type === 'delete-checkpoint')
        level.checkpoints = level.checkpoints.filter((value) => value !== checkpoint);
      else throw new BadRequestException('Unsupported roadmap command.');
    }
    await this.repository.update(
      level.levelNumber,
      {
        checkpoints: level.checkpoints,
        ...this.preservedCheckpointHistory(
          { ...level, checkpoints: priorCheckpoints },
          type === 'delete-checkpoint' ? [command.checkpointIdentity!] : [],
        ),
        ...this.roadmap.historicalValidationChanges(level, level.checkpoints),
      },
      session,
      research,
    );
  }
  private preservedCheckpointHistory(level: RoadmapLevel, deletedIds: string[]) {
    if (
      !level.checkpoints.some(
        (cp) => deletedIds.includes(cp.checkpointIdentity!) && cp.firstValidatedAt,
      )
    )
      return {};
    const dates = [
      level.firstCheckpointValidatedAt,
      ...level.checkpoints.map((cp) => cp.firstValidatedAt),
    ].filter((value): value is Date => !!value);
    return {
      firstCheckpointValidatedAt: new Date(
        Math.min(...dates.map((value) => new Date(value).getTime())),
      ),
    };
  }
}
