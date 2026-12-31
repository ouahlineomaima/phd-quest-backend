import { missingResearchScope, requireResearchScope } from '../../../../database/research-scope';
import type { ResearchContext } from '../../../../database/research-scope';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ClientSession, Types } from 'mongoose';
import type { BackupRecords } from '../../../backup/persistence/interfaces/backup.interface';
import { GoalStatus, GoalType } from '../../../goals/persistence/enums/goal.enums';
import { GoalsService } from '../../../goals/business/services/goals.service';
import {
  goalContainsDate,
  eligiblePromotions,
  validateGoalPeriod,
} from '../../../goals/business/services/goal-periods';
import { migrateObjectives } from '../../../goals/business/services/goal-migration';
import type { GoalRecord } from '../../../goals/persistence/interfaces/goal.interface';
import type { WeeklyPlanRecord } from '../../persistence/interfaces/weekly-plan.interface';
import type { PlanningCommandDto, PlanningGoalDto } from '../../api/dtos/planning.dto';
import { planningDigest, canonicalJson, weeklyPeriod } from './planning-rules';

type Goal = BackupRecords['goals'];
interface PlanningGoalsContext {
  plans: Map<string, WeeklyPlanRecord>;
  originals: Map<string, WeeklyPlanRecord | null>;
  moves: { oldRef: string; newRef: string }[];
  taskGoals: { plan: WeeklyPlanRecord; taskId: string; goalIds: string[]; replace: boolean }[];
  changes: string[];
  issues: {
    code: string;
    id: string;
    message: string;
    goalId?: string;
    promotions?: { scope: GoalType; month?: string }[];
  }[];
}
export interface GoalProjection {
  subjectGoalId?: string;
  importReview?: {
    savedTaskGoals: { taskId: string; goals: { id: string; title: string }[] }[];
    goals: {
      sourceId: string;
      title: string;
      action: 'create' | 'reuse' | 'skip' | 'decision';
      goalId?: string;
    }[];
    eligibleGoals: {
      id: string;
      title: string;
      scope: GoalType;
      weekId: string | null;
      month: string | null;
      status: GoalStatus;
    }[];
    warnings: { taskId: string; goalRef: string; message: string }[];
    associationCount: number;
  };
  goals: Goal[];
  changed: Goal[];
  migration: ReturnType<typeof migrateObjectives>['report'];
}
export function goalRecord(goal: Goal): GoalRecord {
  const { id, ...fields } = goal;
  return {
    ...fields,
    _id: new Types.ObjectId(id),
    createdAt: new Date(goal.createdAt),
    updatedAt: new Date(goal.updatedAt),
    completedAt: goal.completedAt ? new Date(goal.completedAt) : null,
    firstCompletedAt: goal.firstCompletedAt ? new Date(goal.firstCompletedAt) : null,
    firstNativeCompletedAt: goal.firstNativeCompletedAt
      ? new Date(goal.firstNativeCompletedAt)
      : goal.firstNativeCompletedAt === null
        ? null
        : undefined,
  };
}
@Injectable()
export class PlanningGoalsService {
  constructor(private readonly service: GoalsService) {}
  async project(
    command: PlanningCommandDto,
    context: PlanningGoalsContext,
    session: ClientSession,
    now: Date,
    research: ResearchContext = missingResearchScope(),
  ): Promise<GoalProjection> {
    requireResearchScope(research);

    if (
      command.kind !== 'import' &&
      [...context.originals.values()].some(
        (plan) => plan && plan.objectives.length && plan.goalMigrationVersion !== 1,
      )
    )
      throw new ConflictException({
        code: 'GOAL_MIGRATION_REQUIRED',
        message:
          'This plan still contains legacy outcomes. Preview and confirm the verified objective-to-goal migration before editing it.',
      });
    const records = await this.service.records(session, research);
    const originals = JSON.parse(JSON.stringify(records)) as Goal[];
    const plans = [...context.plans.values()].map(
      ({ _id, ...fields }) =>
        JSON.parse(
          JSON.stringify({ id: _id.toString(), ...fields }),
        ) as BackupRecords['weeklyPlans'],
    );
    // Planning projects affected plans only. Validate all final task references below using
    // authoritative persisted states plus the projected changes, including other weeks.
    const migration = migrateObjectives({ weeklyPlans: plans, goals: originals }, false);
    if (migration.report.conflicts.length)
      throw new ConflictException({
        code: 'MIGRATION_CONFLICT',
        message: 'Legacy goal migration needs explicit resolution.',
        details: migration.report.conflicts,
      });
    for (const plan of migration.weeklyPlans) {
      const projected = context.plans.get(plan.weekId)!;
      projected.goalMigrationVersion = 1;
      projected.objectiveGoalMappings = plan.objectiveGoalMappings;
    }
    const goals = migration.goals,
      aliases = new Map<string, string>();
    let importReview: GoalProjection['importReview'];
    const create = (
      input: PlanningGoalDto,
      index: number,
      defaultWeek?: string,
      stableId?: string,
    ) => {
      const id =
        stableId ??
        planningDigest([
          research.workspaceId,
          'planning-goal',
          command.requestId,
          input.draftId ?? index,
        ]).slice(0, 24);
      if (goals.some((goal) => goal.id === id))
        throw new ConflictException('This goal creation was already saved. Start a fresh draft.');
      const scope = input.scope ?? (defaultWeek ? GoalType.Weekly : GoalType.Research);
      const goal: Goal = {
        id,
        title: input.title,
        description: input.description ?? '',
        deliverable: input.deliverable ?? '',
        type: scope,
        scope,
        weekId: scope === GoalType.Weekly ? (input.weekId ?? defaultWeek ?? null) : null,
        month: scope === GoalType.Monthly ? (input.month ?? null) : null,
        targetDate: input.targetDate ?? null,
        relatedWeekId: input.relatedWeekId ?? null,
        relatedRoadmapLevel: input.relatedRoadmapLevel ?? null,
        relatedRoadmapLevelId: input.relatedRoadmapLevelId ?? undefined,
        status: GoalStatus.Active,
        completedAt: null,
        firstCompletedAt: null,
        linkedTaskIds: input.linkedTaskIds ?? [],
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      };
      validateGoalPeriod(goal);
      goals.push(goal);
      if (input.draftId) aliases.set(input.draftId, id);
      context.changes.push('Create ' + scope + ' goal: ' + goal.title);
      return goal;
    };
    (command.plan?.goals ?? []).forEach((input, index) =>
      create(input, index, [...context.plans.values()][0]?.weekId),
    );
    if (
      command.kind === 'import' &&
      command.importedPlan?.schemaVersion === 2 &&
      command.importMode !== 'metadata'
    ) {
      const input = command.importedPlan;
      const plan = context.plans.get(input.weekId)!;
      const choices = command.importGoalResolutions ?? [];
      const declarations = input.goals ?? [];
      if (
        new Set(choices.map((choice) => choice.sourceId)).size !== choices.length ||
        choices.some(
          (choice) =>
            !declarations.some((goal) => goal.id === choice.sourceId) ||
            (choice.action === 'reuse') !== !!choice.goalId,
        )
      )
        throw new BadRequestException(
          'Choose one valid resolution per declared goal. Only reuse accepts a saved goal ID.',
        );
      const eligible = goals.filter(
        (goal) =>
          goal.status !== GoalStatus.Archived &&
          (goalContainsDate(goal, input.startDate) || goalContainsDate(goal, input.endDate)),
      );
      importReview = {
        savedTaskGoals: input.tasks.map((task) => ({
          taskId: task.id,
          goals: goals
            .filter((goal) => goal.linkedTaskIds?.includes(input.weekId + ':' + task.id))
            .map(({ id, title }) => ({ id, title })),
        })),
        goals: [],
        warnings: [],
        associationCount: 0,
        eligibleGoals: eligible.map(({ id, title, scope, weekId, month, status }) => ({
          id,
          title,
          scope: scope ?? GoalType.Research,
          weekId: weekId ?? null,
          month: month ?? null,
          status,
        })),
      };
      const mappings = (plan.importedGoalMappings ??= []);
      const resolved = new Map<string, string>();
      for (const [index, declaration] of declarations.entries()) {
        const binding = mappings.find((row) => row.sourceId === declaration.id);
        const choice = choices.find((row) => row.sourceId === declaration.id);
        if (choice?.action === 'skip') {
          importReview.goals.push({
            sourceId: declaration.id,
            title: declaration.title,
            action: 'skip',
          });
          continue;
        }
        if (binding) {
          if (choice && (choice.action === 'create' || choice.goalId !== binding.goalId)) {
            context.issues.push({
              code: 'IMPORT_GOAL_IDENTITY',
              id: 'import-goal:' + declaration.id,
              message:
                'This file-local ID is already bound. Reuse its saved identity or skip it; use a new file-local ID for a different goal.',
            });
            continue;
          }
          if (!binding.goalId || !eligible.some((goal) => goal.id === binding.goalId)) {
            context.issues.push({
              code: 'IMPORT_GOAL_INELIGIBLE',
              id: 'import-goal:' + declaration.id,
              message:
                'The saved goal is no longer eligible. Skip this declaration or adjust the goal separately.',
            });
            continue;
          }
          resolved.set(declaration.id, binding.goalId);
          importReview.goals.push({
            sourceId: declaration.id,
            title: declaration.title,
            action: 'reuse',
            goalId: binding.goalId,
          });
          continue;
        }
        if (
          !choice &&
          (goals.some(
            (goal) =>
              goal.title.trim().toLocaleLowerCase() ===
              declaration.title.trim().toLocaleLowerCase(),
          ) ||
            declarations.some(
              (goal, other) =>
                other !== index &&
                goal.title.toLocaleLowerCase() === declaration.title.toLocaleLowerCase(),
            ))
        ) {
          context.issues.push({
            code: 'IMPORT_GOAL_DECISION',
            id: 'import-goal:' + declaration.id,
            message:
              'A goal has this title. Explicitly create a separate goal, reuse an eligible goal, or skip it.',
          });
          importReview.goals.push({
            sourceId: declaration.id,
            title: declaration.title,
            action: 'decision',
          });
          continue;
        }
        const goal =
          choice?.action === 'reuse'
            ? eligible.find((goal) => goal.id === choice.goalId)
            : create(
                { title: declaration.title },
                index,
                input.weekId,
                planningDigest([
                  research.workspaceId,
                  'weekly-import-v2',
                  input.weekId,
                  declaration.id,
                ]).slice(0, 24),
              );
        if (!goal)
          throw new BadRequestException('Select an eligible goal owned by this workspace.');
        mappings.push({ sourceId: declaration.id, goalId: goal.id });
        resolved.set(declaration.id, goal.id);
        importReview.goals.push({
          sourceId: declaration.id,
          title: declaration.title,
          action: choice?.action === 'reuse' ? 'reuse' : 'create',
          goalId: goal.id,
        });
      }
      if (mappings.length > 200)
        throw new BadRequestException(
          'A week supports at most 200 persistent imported goal identities.',
        );
      for (const task of input.tasks) {
        if (!plan.tasks.some((row) => row.id === task.id)) continue;
        const selected: string[] = [];
        for (const ref of task.goalRefs ?? []) {
          const id = resolved.get(ref);
          if (id) selected.push(id);
          else
            importReview.warnings.push({
              taskId: task.id,
              goalRef: ref,
              message: 'Association omitted: goal reference is undeclared, skipped or unresolved.',
            });
        }
        importReview.associationCount += new Set(selected).size;
        context.taskGoals.push({
          plan,
          taskId: task.id,
          goalIds: [...new Set(selected)],
          replace: false,
        });
      }
    } else if (command.importGoalResolutions?.length) {
      throw new BadRequestException('Goal import resolutions require a version-2 content import.');
    }
    let subjectGoalId = command.goalId;
    if (command.kind === 'create-goal') {
      if (!command.goal) throw new BadRequestException('Goal fields are required.');
      subjectGoalId = create(
        command.goal,
        0,
        command.goal.scope === GoalType.Weekly && command.date
          ? weeklyPeriod(command.date).weekId
          : undefined,
      ).id;
    }
    if (command.kind === 'edit-goal' || command.kind === 'goal-action') {
      const goal = goals.find((goal) => goal.id === command.goalId);
      if (!goal) throw new NotFoundException('Goal not found.');
      if (
        command.goalVersion !== planningDigest(originals.find((goal) => goal.id === command.goalId))
      )
        throw new ConflictException({
          code: 'STALE_RECORD',
          message: 'This goal changed. Inspect its latest saved version before retrying.',
        });
      if (goal.status === GoalStatus.Archived)
        throw new ConflictException(
          'Archived goals retain their history and cannot be edited or reopened.',
        );
      if (command.kind === 'edit-goal') {
        if (!command.goal) throw new BadRequestException('Goal fields are required.');
        const { draftId: _draft, promotionConfirmed: _promotion, ...fields } = command.goal;
        if (
          fields.scope &&
          (fields.scope !== goal.scope ||
            fields.weekId !== goal.weekId ||
            fields.month !== goal.month)
        )
          context.changes.push(
            'Explicitly change goal scope/period to ' +
              fields.scope +
              ' ' +
              (fields.weekId ?? fields.month ?? '') +
              '. Identity, existing validation and history are preserved.',
          );
        context.changes.push(
          'Update goal: ' + fields.title + '. Review the selected contributions before confirming.',
        );
        Object.assign(goal, fields, {
          type: fields.scope ?? goal.type,
          updatedAt: now.toISOString(),
        });
      } else {
        if (!command.goalAction) throw new BadRequestException('Choose a goal action.');
        context.changes.push(
          'Confirm ' +
            command.goalAction +
            ' for ' +
            goal.title +
            '. Task progress, XP and existing history remain independent.',
        );
      }
    }
    const states = await this.service.taskStates(
      [...new Set(goals.flatMap((goal) => goal.linkedTaskIds ?? []))],
      session,
      research,
    );
    const byRef = new Map(states.map((task) => [task.sourceId, task]));
    for (const original of context.originals.values())
      if (original)
        for (const task of original.tasks) byRef.delete(original.weekId + ':' + task.id);
    for (const plan of context.plans.values())
      for (const task of plan.tasks)
        byRef.set(plan.weekId + ':' + task.id, {
          sourceId: plan.weekId + ':' + task.id,
          weekId: plan.weekId,
          taskId: task.id,
          title: task.title,
          date: task.date,
          status: task.status,
        });
    for (const { oldRef, newRef } of context.moves)
      for (const goal of goals)
        if (goal.linkedTaskIds?.includes(oldRef))
          goal.linkedTaskIds = goal.linkedTaskIds.map((ref) => (ref === oldRef ? newRef : ref));
    for (const operation of context.taskGoals) {
      const selected = operation.goalIds.map((id) => aliases.get(id) ?? id),
        ref = operation.plan.weekId + ':' + operation.taskId;
      if (new Set(selected).size !== selected.length)
        throw new BadRequestException('Select each contributing goal once.');
      if (selected.some((id) => !goals.some((goal) => goal.id === id)))
        throw new BadRequestException(
          'A selected contributing goal no longer exists. Refresh the choices.',
        );
      for (const goal of goals) {
        const had = goal.linkedTaskIds?.includes(ref) ?? false,
          wants = selected.includes(goal.id);
        if (had === wants || (had && !wants && !operation.replace)) continue;
        if (goal.status === GoalStatus.Archived)
          throw new ConflictException('An archived goal association is protected.');
        goal.linkedTaskIds = wants
          ? [...(goal.linkedTaskIds ?? []), ref]
          : (goal.linkedTaskIds ?? []).filter((source) => source !== ref);
        context.changes.push(
          (wants ? 'Link task to goal: ' : 'Remove explicitly deselected contribution from: ') +
            goal.title,
        );
      }
    }
    if (
      new Set((command.goalResolutions ?? []).map((resolution) => resolution.goalId)).size !==
      (command.goalResolutions?.length ?? 0)
    )
      throw new BadRequestException('Resolve each affected goal only once.');
    for (const resolution of command.goalResolutions ?? []) {
      const goal = goals.find((goal) => goal.id === resolution.goalId);
      if (!goal) throw new BadRequestException('Promotion goal no longer exists.');
      if (goal.status === GoalStatus.Archived)
        throw new ConflictException('Archived goals cannot be promoted.');
      if (resolution.action === 'unlink') {
        const affected = [
          ...context.moves.map((move) => move.newRef),
          ...(command.kind === 'move-task'
            ? [...context.plans.values()].flatMap((plan) =>
                plan.tasks
                  .filter((task) => task.id === command.taskId)
                  .map((task) => plan.weekId + ':' + task.id),
              )
            : []),
          ...context.taskGoals
            .filter((operation) => operation.goalIds.includes(goal.id))
            .map((operation) => operation.plan.weekId + ':' + operation.taskId),
        ];
        if (!affected.length)
          throw new BadRequestException(
            'Remove unwanted activity links explicitly in the goal editor.',
          );
        goal.linkedTaskIds = (goal.linkedTaskIds ?? []).filter((ref) => !affected.includes(ref));
        context.changes.push(
          'Explicitly unlink this task from ' +
            goal.title +
            '; the goal and its history are preserved.',
        );
      } else {
        const dates = (goal.linkedTaskIds ?? [])
          .map((ref) => byRef.get(ref)?.date)
          .filter((date): date is string => !!date);
        if (
          !eligiblePromotions(goal, dates).some(
            (option) =>
              option.scope === resolution.scope &&
              (option.month ?? null) === (resolution.month ?? null),
          )
        )
          throw new BadRequestException(
            'That promotion cannot contain all existing and proposed task dates.',
          );
        Object.assign(goal, {
          scope: resolution.scope,
          type: resolution.scope,
          weekId: null,
          month: resolution.scope === GoalType.Monthly ? resolution.month : null,
        });
        context.changes.push(
          'Explicitly promote ' +
            goal.title +
            ' to ' +
            resolution.scope +
            (resolution.month ? ' / ' + resolution.month : '') +
            '. Identity and validation history are preserved.',
        );
      }
    }
    for (const goal of goals) {
      validateGoalPeriod(goal);
      await this.service.validateMetadata(goal, session, research);
      const refs = goal.linkedTaskIds ?? [];
      if (
        refs.length > 200 ||
        new Set(refs).size !== refs.length ||
        refs.some((ref) => !byRef.has(ref))
      )
        throw new BadRequestException(
          'Every goal contribution must reference one existing weekId:taskId.',
        );
      const dates = refs.map((ref) => byRef.get(ref)!.date);
      if (dates.some((date) => !goalContainsDate(goal, date)))
        context.issues.push({
          code: 'GOAL_PERIOD_CONFLICT',
          id: 'goal:' + goal.id,
          goalId: goal.id,
          message:
            goal.title +
            ' has task dates outside its ' +
            (goal.scope ?? 'research') +
            ' period. Explicitly promote it, unlink this task or cancel.',
          promotions: eligiblePromotions(goal, dates),
        });
    }
    const contributionCounts = new Map<string, number>();
    for (const goal of goals)
      for (const ref of goal.linkedTaskIds ?? []) {
        const count = (contributionCounts.get(ref) ?? 0) + 1;
        contributionCounts.set(ref, count);
        if (
          count > 100 &&
          context.taskGoals.some(
            (operation) => operation.plan.weekId + ':' + operation.taskId === ref,
          )
        )
          throw new BadRequestException('A task can contribute to at most 100 goals.');
      }
    const changed = goals.filter(
      (goal) =>
        canonicalJson(goal) !==
        canonicalJson(originals.find((original) => original.id === goal.id)),
    );
    for (const goal of changed)
      if (
        originals.some((original) => original.id === goal.id) &&
        !migration.report.mappings.some((mapping) => mapping.goalId === goal.id)
      )
        goal.updatedAt = now.toISOString();
    return { goals, changed, migration: migration.report, importReview, subjectGoalId };
  }
  async persist(
    projection: GoalProjection,
    command: PlanningCommandDto,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    for (const goal of projection.changed)
      await this.service.persist(goalRecord(goal), session, research);
    if (command.kind === 'goal-action')
      await this.service.transition(command.goalId!, command.goalAction!, session, research);
  }
}
