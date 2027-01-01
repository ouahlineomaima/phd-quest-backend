import { weeklyCapacity } from '../../../daily-activity/business/services/personal-streak';
import { WorkloadService } from './workload.service';
import { ResearchPreviewService } from '../../../../database/research-preview.service';
import { RoadmapRepository } from '../../../roadmap/persistence/repositories/roadmap.repository';
import { RoadmapService } from '../../../roadmap/business/services/roadmap.service';

import { ResearchWriteService } from '../../../../database/research-write.service';
import { WorkspacePermission } from '../../../workspaces/business/permissions';
import { missingResearchScope, requireResearchScope } from '../../../../database/research-scope';
import type { ResearchContext } from '../../../../database/research-scope';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { ClientSession, Connection, Types } from 'mongoose';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { applicationRevision } from '../../../../database/application-write';
import { ApplicationClock } from '../../../../common/application-clock';
import { AchievementsService } from '../../../achievements/business/services/achievements.service';
import { GoalsService } from '../../../goals/business/services/goals.service';
import { GoalType } from '../../../goals/persistence/enums/goal.enums';
import { WeeklyPlansRepository } from '../../persistence/repositories/weekly-plans.repository';
import { PlanningReferencesRepository } from '../../persistence/repositories/planning-references.repository';
import type {
  StoredTask,
  WeeklyObjective,
  WeeklyPlanRecord,
} from '../../persistence/interfaces/weekly-plan.interface';
import { Priority, TaskStatus } from '../../persistence/enums/task.enums';
import {
  ConfirmPlanningDto,
  PlanningCommandDto,
  PlanningObjectiveDto,
  PlanningPlanDto,
  PlanningTaskDto,
} from '../../api/dtos/planning.dto';
import { ImportTaskDto } from '../../api/dtos/import-plan.dto';
import {
  ResourceImportService,
  type ResourceImportProjection,
} from '../../../resources/business/services/resource-import.service';
import { PlanningGoalsService, type GoalProjection } from './planning-goals.service';
import type { GoalPromotion } from '../../../goals/business/services/goal-periods';
import { validatePlan, calendarOrdinal } from './plan-validation';
import {
  assertPlanVersion,
  objectiveDetails,
  planVersion,
  planningDigest,
  suggestedXp,
  weeklyPeriod,
  workload,
} from './planning-rules';

export interface PlanningIssue {
  goalId?: string;
  promotions?: GoalPromotion[];
  code: string;
  id: string;
  message: string;
}
interface GoalProposal {
  plan: WeeklyPlanRecord;
  objective: WeeklyObjective;
  input: PlanningObjectiveDto;
}
interface TaskGoals {
  plan: WeeklyPlanRecord;
  taskId: string;
  goalIds: string[];
  replace: boolean;
}
interface Projection {
  checkpointLinks?: { levelNumber: number; checkpointId: string; goalIds: string[] }[];
  resourceProjection?: ResourceImportProjection;
  goalProjection?: GoalProjection;
  plans: Map<string, WeeklyPlanRecord>;
  originals: Map<string, WeeklyPlanRecord | null>;
  deleted: string[];
  moves: { oldRef: string; newRef: string }[];
  issues: PlanningIssue[];
  goalProposals: GoalProposal[];
  taskGoals: TaskGoals[];
  changes: string[];
  selectedWeekId: string;
}

@Injectable()
export class WeeklyPlanningService {
  constructor(
    @InjectConnection() private readonly connection: Connection,
    private readonly repository: WeeklyPlansRepository,
    private readonly references: PlanningReferencesRepository,
    private readonly goals: GoalsService,
    private readonly clock: ApplicationClock,
    private readonly achievements: AchievementsService,
    private readonly planningGoals: PlanningGoalsService,
    private readonly writes: ResearchWriteService,
    private readonly previews: ResearchPreviewService,
    private readonly resourceImport: ResourceImportService,
    private readonly roadmapRepository: RoadmapRepository,
    private readonly roadmap: RoadmapService,
    private readonly workloadAnalytics: WorkloadService,
  ) {}

  async context(date: string, research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);

    const period = weeklyPeriod(date);
    return this.connection.transaction(
      async (session) => {
        const plan = await this.repository.recordByWeek(period.weekId, session, research);
        return {
          ...period,
          defaultCapacityMinutes: await weeklyCapacity(this.connection, research, session),
          plan: plan ? this.repository.toResponse(plan) : null,
          goals: await this.goals.list(
            { scope: GoalType.Weekly, weekId: period.weekId },
            session,
            undefined,
            research,
          ),
        };
      },
      { readConcern: { level: 'snapshot' } },
    );
  }

  private checked(command: PlanningCommandDto): PlanningCommandDto {
    const dto = plainToInstance(PlanningCommandDto, command);
    const errors = validateSync(dto, { whitelist: true, forbidNonWhitelisted: true });
    if (errors.length)
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Planning fields are invalid.',
        details: errors.map((error) => ({
          field: error.property,
          message: 'Check this field and its nested values.',
        })),
      });
    if (dto.goalCheckpointLinks !== undefined && !['create-goal', 'edit-goal'].includes(dto.kind))
      throw new BadRequestException('Checkpoint selections require a goal editor.');
    if (
      ['upsert-objective', 'validate-objective', 'reopen-objective', 'delete-objective'].includes(
        dto.kind,
      ) ||
      dto.plan?.objectives ||
      dto.objective ||
      dto.task?.objectiveId !== undefined
    )
      throw new ConflictException({
        code: 'OBJECTIVES_RETIRED',
        message:
          'Weekly outcomes are now Goals. Use unified goal creation and contributing goal links; legacy objectives are read-only compatibility history.',
      });
    if (dto.goal && !['create-goal', 'edit-goal'].includes(dto.kind))
      throw new BadRequestException('Goal fields require a goal operation.');
    if (dto.plan?.goals && dto.kind !== 'create-plan')
      throw new BadRequestException('Initial goals are accepted only when creating a weekly plan.');
    if (dto.task && !['create-task', 'edit-task', 'duplicate-task', 'move-task'].includes(dto.kind))
      throw new BadRequestException('Task fields are not supported by this operation.');
    if (
      dto.kind === 'move-task' &&
      Object.entries(dto.task ?? {}).some(
        ([key, value]) => value !== undefined && key !== 'objectiveId',
      )
    )
      throw new BadRequestException(
        'Rescheduling accepts an objective resolution, not task field edits. Edit other fields separately.',
      );
    if (dto.kind === 'duplicate-task' && dto.task?.id !== undefined)
      throw new BadRequestException('Duplication always creates a fresh task identity.');
    if (dto.objective && dto.kind !== 'upsert-objective')
      throw new BadRequestException('Objective fields require an objective operation.');
    if (dto.importedPlan && dto.kind !== 'import')
      throw new BadRequestException('Imported JSON is accepted only by an import operation.');
    if (dto.resourceResolutions && (!dto.importedPlan?.resourceImport || dto.kind !== 'import'))
      throw new BadRequestException('Resource resolutions require an import with resourceImport.');
    if (
      dto.plan &&
      ![
        'create-plan',
        'edit-plan',
        'create-task',
        'duplicate-task',
        'move-task',
        'import',
      ].includes(dto.kind)
    )
      throw new BadRequestException('Plan metadata is not supported by this operation.');
    if (dto.plan?.tasks && dto.kind !== 'create-plan')
      throw new BadRequestException('Initial task arrays are accepted only when creating a plan.');
    if (dto.plan?.objectives && !['create-plan', 'import'].includes(dto.kind))
      throw new BadRequestException('Use the objective editor to change objectives.');
    const objectiveIds = (dto.plan?.objectives ?? []).flatMap((objective) =>
      objective.id ? [objective.id] : [],
    );
    if (new Set(objectiveIds).size !== objectiveIds.length)
      throw new BadRequestException('An objective identity may be submitted only once.');
    if (
      new Set((dto.workload ?? []).map((draft) => draft.weekId)).size !==
      (dto.workload?.length ?? 0)
    )
      throw new BadRequestException('Submit one workload draft per week.');
    if (
      new Set((dto.resolutions ?? []).map((choice) => choice.id)).size !==
      (dto.resolutions?.length ?? 0)
    )
      throw new BadRequestException('Choose a single resolution per import conflict.');
    if (
      dto.importMode === 'metadata' &&
      (dto.plan?.objectives?.length || dto.workload?.some((draft) => draft.estimates?.length))
    )
      throw new BadRequestException(
        'Metadata-only imports cannot modify tasks or objectives. Choose merge to make those explicit changes.',
      );
    return JSON.parse(JSON.stringify(dto)) as PlanningCommandDto;
  }

  async preview(input: PlanningCommandDto, research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);

    const command = this.checked(input);
    return this.connection.transaction(
      async (session) => {
        const revision = await applicationRevision(this.connection, session, research);
        const projection = await this.project(command, session, research);
        const workloadAnalytics = projection.plans.size
          ? await this.workloadAnalytics.projected(projection.plans.values(), research, session)
          : null;
        return {
          workloadAnalytics,
          command,
          revision,
          digest: this.previews.proof('planning', research, command, revision),
          canConfirm: !projection.issues.length,
          plans: [...projection.plans.values()].map((plan) => this.repository.toResponse(plan)),
          changes: projection.changes,
          issues: projection.issues,
          selectedWeekId: projection.selectedWeekId,
          versions: Object.fromEntries(
            [...projection.originals].flatMap(([weekId, plan]) =>
              plan ? [[weekId, planVersion(plan)]] : [],
            ),
          ),
          preservedGoalLinks:
            'Changing an objective goal preserves its existing task-to-goal links. Remove those separately only when explicitly intended.',
          goals: projection.goalProjection?.goals ?? [],
          goalImport: projection.goalProjection?.importReview ?? null,
          resourceImport: projection.resourceProjection
            ? this.resourceImport.response(projection.resourceProjection)
            : null,
        };
      },
      { readConcern: { level: 'snapshot' } },
    );
  }

  private writePermissions(command: PlanningCommandDto): WorkspacePermission[] {
    const actions: Record<string, WorkspacePermission> = {
      'create-plan': WorkspacePermission.PLAN_CREATE,
      'create-task': WorkspacePermission.TASK_CREATE,
      'duplicate-task': WorkspacePermission.TASK_CREATE,
      'edit-task': WorkspacePermission.TASK_UPDATE,
      'move-task': WorkspacePermission.TASK_UPDATE,
      'delete-task': WorkspacePermission.TASK_DELETE,
      import: WorkspacePermission.PLAN_IMPORT,
      'create-goal': WorkspacePermission.GOAL_CREATE,
      'edit-goal': WorkspacePermission.GOAL_UPDATE,
      'goal-action':
        command.goalAction === 'archive'
          ? WorkspacePermission.GOAL_ARCHIVE
          : command.goalAction === 'reopen'
            ? WorkspacePermission.GOAL_REOPEN
            : WorkspacePermission.GOAL_VALIDATE,
    };
    return [
      WorkspacePermission.PLAN_UPDATE,
      ...(actions[command.kind] ? [actions[command.kind]] : []),
      ...(command.importedPlan?.resourceImport ? [WorkspacePermission.RESOURCE_MANAGE] : []),
      ...(command.goalCheckpointLinks !== undefined ? [WorkspacePermission.ROADMAP_UPDATE] : []),
      ...(command.importedPlan?.schemaVersion === 2
        ? [WorkspacePermission.GOAL_CREATE, WorkspacePermission.GOAL_UPDATE]
        : []),
    ];
  }
  async confirm(input: ConfirmPlanningDto, research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);

    const command = this.checked(input.command);
    if (
      !Number.isSafeInteger(input.revision) ||
      input.revision < 0 ||
      !this.previews.verify('planning', research, command, input.revision, input.digest)
    )
      throw new ConflictException({
        code: 'STALE_PREVIEW',
        message: 'The planning draft changed. Review a fresh preview.',
      });
    return this.writes.run(research, this.writePermissions(command), async (session) => {
      if ((await applicationRevision(this.connection, session, research)) !== input.revision + 1)
        throw new ConflictException({
          code: 'STALE_PREVIEW',
          message:
            'The workspace changed after this preview. Your draft is retained. Review the latest state before confirming again.',
        });
      const projection = await this.project(command, session, research);
      if (projection.issues.length)
        throw new ConflictException({
          code: projection.issues[0].code,
          message: projection.issues[0].message,
          details: projection.issues,
        });
      for (const plan of projection.plans.values())
        await this.repository.savePlanning(plan, session, research);
      for (const move of projection.moves)
        await this.references.migrate(move.oldRef, move.newRef, session, research);
      const removedTaskRefs: string[] = [];
      for (const [weekId, original] of projection.originals) {
        if (!original) continue;
        const remaining = new Set(projection.plans.get(weekId)?.tasks.map((task) => task.id) ?? []);
        for (const task of original.tasks) {
          const ref = weekId + ':' + task.id;
          if (!remaining.has(task.id) && !projection.moves.some((move) => move.oldRef === ref))
            removedTaskRefs.push(ref);
        }
      }
      if (removedTaskRefs.length)
        await this.references.removeResourceLinks(removedTaskRefs, session, research);
      for (const id of projection.deleted)
        await this.repository.removePlanning(id, session, research);
      await this.planningGoals.persist(projection.goalProjection!, command, session, research);
      for (const update of projection.checkpointLinks ?? [])
        await this.roadmap.linkGoalsInside(
          update.levelNumber,
          update.checkpointId,
          update.goalIds,
          session,
          research,
        );
      if (projection.resourceProjection)
        await this.resourceImport.persist(projection.resourceProjection, session, research);
      await this.achievements.evaluateCurrent(session, research);
      const plans = [];
      for (const plan of projection.plans.values()) {
        const saved = await this.repository.recordById(plan._id.toString(), session, research);
        plans.push(this.repository.toResponse(saved!));
      }
      return {
        plans,
        goals: await this.goals.list({}, session, undefined, research),
        deletedPlanIds: projection.deleted,
        selectedWeekId: projection.selectedWeekId,
        changes: projection.changes,
        resourceImport: projection.resourceProjection
          ? this.resourceImport.response(projection.resourceProjection)
          : null,
      };
    });
  }

  private async project(
    command: PlanningCommandDto,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ): Promise<Projection> {
    requireResearchScope(research);

    const result: Projection = {
      plans: new Map(),
      originals: new Map(),
      deleted: [],
      moves: [],
      issues: [],
      goalProposals: [],
      taskGoals: [],
      changes: [],
      selectedWeekId: '',
    };
    const validFinal = new Set<string>();
    const now = this.clock.now();
    const remember = (record: WeeklyPlanRecord) => {
      const existing = result.plans.get(record.weekId);
      if (existing) return existing;
      result.originals.set(record.weekId, record);
      const draft: WeeklyPlanRecord = {
        ...record,
        tasks: record.tasks.map((task) => ({ ...task })),
        objectiveDetails: objectiveDetails(record),
        retiredTaskIds: [...(record.retiredTaskIds ?? [])],
      };
      result.plans.set(record.weekId, draft);
      return draft;
    };
    const week = async (date: string, fields: PlanningPlanDto = {}) => {
      const period = weeklyPeriod(date);
      if (result.plans.has(period.weekId)) return result.plans.get(period.weekId)!;
      const saved = await this.repository.recordByWeek(period.weekId, session, research);
      if (saved) return remember(saved);
      const plan: WeeklyPlanRecord = {
        _id: new Types.ObjectId(),
        schemaVersion: 1,
        ...period,
        title: fields.title ?? 'Research week of ' + period.startDate,
        phase: fields.phase ?? '',
        theme: fields.theme ?? '',
        notes: fields.notes ?? '',
        capacityMinutes:
          fields.capacityMinutes ?? (await weeklyCapacity(this.connection, research, session)),
        objectives: [],
        objectiveDetails: [],
        tasks: [],
        createdAt: now,
        updatedAt: now,
      };
      result.originals.set(period.weekId, null);
      result.plans.set(period.weekId, plan);
      result.changes.push('Create weekly plan: ' + period.startDate + ' – ' + period.endDate);
      return plan;
    };
    const requiredDate = (date?: string) => {
      if (!date) throw new BadRequestException('Choose a scheduled calendar date.');
      weeklyPeriod(date);
      return date;
    };
    let source: WeeklyPlanRecord | undefined;
    if (command.planId) {
      const record = await this.repository.recordById(command.planId, session, research);
      if (!record) throw new NotFoundException('Weekly plan not found.');
      assertPlanVersion(record, command.editVersion);
      source = remember(record);
      result.selectedWeekId = source.weekId;
    }
    const requiredSource = () => {
      if (!source)
        throw new BadRequestException('Choose an existing weekly plan and its current version.');
      return source;
    };
    const sourceTask = () => {
      const plan = requiredSource();
      const task = plan.tasks.find((item) => item.id === command.taskId);
      if (!task) throw new NotFoundException('Task not found in the selected week.');
      return task;
    };
    const addTask = (plan: WeeklyPlanRecord, input: PlanningTaskDto, index = 0) => {
      const id = input.id ?? 't-' + planningDigest([command.requestId, index]).slice(0, 32);
      if (plan.tasks.some((task) => task.id === id) || plan.retiredTaskIds?.includes(id))
        throw new ConflictException(
          'This task identity already exists or was retired. Start a new creation draft.',
        );
      const task = this.task(input, id, input.date ?? command.date, research);
      plan.tasks.push(task);
      if (input.goalIds)
        result.taskGoals.push({ plan, taskId: id, goalIds: input.goalIds, replace: false });
      validFinal.add(plan.weekId);
      result.changes.push('Add task: ' + task.title);
      return task;
    };
    const objective = (plan: WeeklyPlanRecord, input: PlanningObjectiveDto, index = 0) => {
      const id =
        command.objectiveId ??
        input.id ??
        'o-' + planningDigest([command.requestId, index]).slice(0, 32);
      if (command.objectiveId && input.id && input.id !== command.objectiveId)
        throw new BadRequestException('Objective identity is immutable.');
      const previous = plan.objectiveDetails!.find((item) => item.id === id);
      const item: WeeklyObjective = {
        id,
        title: input.title,
        description: input.description ?? previous?.description ?? '',
        deliverable: input.deliverable ?? previous?.deliverable ?? '',
        goalId: previous?.goalId ?? null,
        validatedAt: previous?.validatedAt ?? null,
        firstValidatedAt: previous?.firstValidatedAt ?? null,
        ...(previous?.importKey ? { importKey: previous.importKey } : {}),
      };
      if (command.objectiveId && !previous)
        throw new NotFoundException('Weekly objective not found.');
      plan.objectiveDetails = previous
        ? plan.objectiveDetails!.map((entry) => (entry.id === id ? item : entry))
        : [...plan.objectiveDetails!, item];
      if (input.goalMode === 'independent') item.goalId = null;
      if (input.goalMode === 'create' || input.goalMode === 'existing')
        result.goalProposals.push({ plan, objective: item, input });
      else if (input.goalTaskIds?.length)
        throw new BadRequestException(
          'Choose a Research Goal before selecting contributing task links.',
        );
      result.changes.push((previous ? 'Edit' : 'Add') + ' objective: ' + item.title);
      return item;
    };

    switch (command.kind) {
      case 'create-plan': {
        const date = requiredDate(command.date),
          period = weeklyPeriod(date);
        const exists = await this.repository.recordByWeek(period.weekId, session, research);
        if (exists)
          throw new ConflictException({
            code: 'WEEK_EXISTS',
            message: 'A weekly plan already exists for this period.',
            details: { planId: exists._id.toString(), weekId: exists.weekId },
          });
        const plan = await week(date, command.plan);
        (command.plan?.objectives ?? []).forEach((input, index) => objective(plan, input, index));
        (command.plan?.tasks ?? []).forEach((input, index) => addTask(plan, input, index));
        result.selectedWeekId = plan.weekId;
        validFinal.add(plan.weekId);
        break;
      }
      case 'edit-plan': {
        const plan = requiredSource();
        if (command.date && weeklyPeriod(command.date).weekId !== plan.weekId)
          throw new BadRequestException(
            'Weekly periods are immutable. Reschedule individual tasks instead.',
          );
        if (command.plan?.objectives || command.plan?.tasks)
          throw new BadRequestException(
            'Use the objective or task editor to change embedded records.',
          );
        Object.assign(plan, command.plan ?? {});
        result.changes.push('Update weekly metadata and explicitly selected capacity.');
        break;
      }
      case 'create-task':
      case 'duplicate-task': {
        let input = command.task;
        if (command.kind === 'duplicate-task') {
          const old = sourceTask();
          input = {
            title: old.title,
            description: old.description,
            estimatedMinutes: old.estimatedMinutes,
            xpReward: old.xpReward,
            priority: old.priority,
            isOptional: old.isOptional,
            deliverable: old.deliverable,
            ...input,
          };
          // Identity, objective, external associations and history are never inherited.
          delete input.id;
        }
        if (!input) throw new BadRequestException('Task fields are required.');
        const date = requiredDate(input.date ?? command.date);
        const plan = await week(date, command.plan);
        addTask(plan, { ...input, date });
        result.selectedWeekId = plan.weekId;
        break;
      }
      case 'edit-task': {
        const old = sourceTask(),
          input = command.task ?? {};
        if (input.id && input.id !== old.id)
          throw new BadRequestException('Task identity is immutable.');
        if ((input.date && input.date !== old.date) || (command.date && command.date !== old.date))
          throw new ConflictException('Use Reschedule Task to change its scheduled date.');
        this.protect(old, input);
        if (
          input.xpReward !== undefined &&
          input.xpReward !== old.xpReward &&
          (await this.references.rewarded(source!.weekId + ':' + old.id, session, research))
        )
          throw new ConflictException({
            code: 'PROTECTED_XP',
            message: 'This task has historical XP. Its reward is immutable even after reopening.',
          });
        Object.assign(old, this.task({ ...old, ...input }, old.id, old.date, research), {
          actualMinutes: old.actualMinutes,
          status: old.status,
          completedAt: old.completedAt,
          firstCompletedAt: old.firstCompletedAt,
        });
        if (input.goalIds)
          result.taskGoals.push({
            plan: source!,
            taskId: old.id,
            goalIds: input.goalIds,
            replace: true,
          });
        result.changes.push('Edit task: ' + old.title);
        break;
      }
      case 'move-task': {
        const task = sourceTask();
        await this.unstarted(source!, [task], session, true, research);
        const date = requiredDate(command.date);
        const destination = await week(date, command.plan);
        const crossWeek = destination.weekId !== source!.weekId;

        if (crossWeek) {
          if (destination.tasks.some((item) => item.id === task.id))
            throw new ConflictException(
              'The destination already contains this local task ID. Choose a different week; existing identities were preserved.',
            );
          source!.tasks = source!.tasks.filter((item) => item.id !== task.id);
          source!.retiredTaskIds = [...new Set([...(source!.retiredTaskIds ?? []), task.id])];
          destination.retiredTaskIds = (destination.retiredTaskIds ?? []).filter(
            (id) => id !== task.id,
          );
          destination.tasks.push(task);
          result.moves.push({
            oldRef: source!.weekId + ':' + task.id,
            newRef: destination.weekId + ':' + task.id,
          });
          validFinal.add(destination.weekId);
        }
        task.date = date;
        if (crossWeek) task.objectiveId = null; // Legacy pointer is historical; unified goal references migrate atomically.
        result.selectedWeekId = destination.weekId;
        result.changes.push(
          'Reschedule ' +
            task.title +
            ' to ' +
            date +
            '. Current goal, skill and meeting links move atomically.',
        );
        break;
      }
      case 'delete-task': {
        const task = sourceTask();
        this.confirmation(command, 'DELETE TASK');
        await this.unstarted(source!, [task], session, undefined, research);
        source!.tasks = source!.tasks.filter((item) => item.id !== task.id);
        source!.retiredTaskIds = [...new Set([...(source!.retiredTaskIds ?? []), task.id])];
        result.changes.push('Delete unstarted task: ' + task.title);
        break;
      }
      case 'upsert-objective': {
        if (!command.objective) throw new BadRequestException('Objective fields are required.');
        objective(requiredSource(), command.objective);
        break;
      }
      case 'validate-objective':
      case 'reopen-objective':
      case 'delete-objective': {
        const plan = requiredSource(),
          item = plan.objectiveDetails!.find((entry) => entry.id === command.objectiveId);
        if (!item) throw new NotFoundException('Weekly objective not found.');
        if (command.kind === 'delete-objective') {
          this.confirmation(command, 'DELETE OBJECTIVE');
          if (
            item.goalId ||
            item.firstValidatedAt ||
            item.validatedAt ||
            plan.tasks.some((task) => task.objectiveId === item.id)
          )
            throw new ConflictException(
              'This objective has task/goal links or validation history. Resolve its links explicitly; historical objectives are preserved.',
            );
          plan.objectiveDetails = plan.objectiveDetails!.filter((entry) => entry.id !== item.id);
        } else {
          item.validatedAt = command.kind === 'validate-objective' ? now : null;
          if (item.validatedAt) item.firstValidatedAt ??= now;
        }
        result.changes.push(
          command.kind + ': ' + item.title + '. Goal completion and XP stay independent.',
        );
        break;
      }
      case 'delete-plan': {
        const plan = requiredSource();
        this.confirmation(command, 'DELETE PLAN');
        await this.unstarted(plan, plan.tasks, session, undefined, research);
        if (
          plan.objectiveDetails!.some(
            (item) => item.goalId || item.validatedAt || item.firstValidatedAt,
          ) ||
          (await this.references.relatedWeek(plan.weekId, session, research))
        )
          throw new ConflictException(
            'This weekly plan has Research Goal references or objective history. Preserve it or explicitly resolve eligible links first.',
          );
        result.deleted.push(plan._id.toString());
        result.plans.delete(plan.weekId);
        result.changes.push(
          'Delete the eligible unstarted weekly plan and its unreferenced contents.',
        );
        break;
      }
      case 'workload':
        requiredSource();
        break;
      case 'import': {
        if (!command.importedPlan)
          throw new BadRequestException('A version-1 weekly plan is required.');
        const imported = validatePlan(command.importedPlan);
        const plan = await week(imported.startDate, command.plan);
        const original = result.originals.get(plan.weekId);
        if (command.requireNewWeek && original)
          throw new ConflictException({
            code: 'WEEK_EXISTS',
            message: 'This weekly plan already exists. Use the explicit merge editor.',
          });
        if (!original || command.updateMetadata || command.importMode === 'metadata') {
          plan.title = imported.title;
          if (imported.notes !== undefined) plan.notes = imported.notes;
        }
        const existingWeeklyGoals = await this.goals.list(
          { scope: GoalType.Weekly, weekId: plan.weekId },
          session,
          undefined,
          research,
        );
        if (command.importMode !== 'metadata') {
          for (const input of imported.tasks) {
            const existing = plan.tasks.find((task) => task.id === input.id);
            if (!existing) {
              if (plan.retiredTaskIds?.includes(input.id)) {
                const id = 'task:' + input.id;
                if (
                  !command.resolutions?.some(
                    (entry) => entry.id === id && entry.action === 'preserve',
                  )
                )
                  result.issues.push({
                    code: 'IDENTITY_CONFLICT',
                    id,
                    message:
                      'Imported task ' +
                      input.id +
                      ' was deleted or moved from this week. Preserve its retired identity; create new work through New Task.',
                  });
                continue;
              }
              addTask(plan, input, plan.tasks.length);
              continue;
            }
            const protectedChange =
              (existing.status !== TaskStatus.Pending &&
                (input.estimatedMinutes !== existing.estimatedMinutes ||
                  input.xpReward !== existing.xpReward ||
                  input.date !== existing.date)) ||
              (input.xpReward !== existing.xpReward &&
                (!!existing.firstCompletedAt ||
                  (await this.references.rewarded(
                    plan.weekId + ':' + existing.id,
                    session,
                    research,
                  )))) ||
              (input.date !== existing.date &&
                (existing.actualMinutes > 0 ||
                  !!existing.firstCompletedAt ||
                  (
                    await this.references.blockers(
                      [plan.weekId + ':' + existing.id],
                      session,
                      true,
                      research,
                    )
                  ).length > 0));
            if (protectedChange) {
              const id = 'task:' + input.id;
              if (
                !command.resolutions?.some(
                  (entry) => entry.id === id && entry.action === 'preserve',
                )
              )
                result.issues.push({
                  code: 'PROTECTED_TASK',
                  id,
                  message:
                    'Keep existing task ' +
                    existing.title +
                    ': its XP, estimate or date is protected by status or history.',
                });
              else
                result.changes.push(
                  'Preserve protected task ' + existing.id + '; skip its incoming update.',
                );
              continue;
            }
            const changedFields = (
              [
                'date',
                'title',
                'description',
                'estimatedMinutes',
                'xpReward',
                'priority',
                'isOptional',
                'deliverable',
              ] as const
            ).filter((field) => input[field] !== undefined && input[field] !== existing[field]);
            const history = {
              status: existing.status,
              actualMinutes: existing.actualMinutes,
              completedAt: existing.completedAt,
              firstCompletedAt: existing.firstCompletedAt,
              objectiveId: existing.objectiveId,
            };
            const { goalRefs: _goalRefs, ...taskFields } = input;
            Object.assign(existing, taskFields, history);
            result.changes.push(
              changedFields.length
                ? 'Update task ' +
                    input.id +
                    ': ' +
                    changedFields.join(', ') +
                    '. Preserve actual time, history and links.'
                : 'Preserve unchanged task ' + input.id + '.',
            );
          }
          if (imported.schemaVersion === 1) {
            const objectives = imported.objectives!;
            const exactLegacyRepeat =
              !!original &&
              objectives.length === original.objectives.length &&
              objectives.every((title, index) => title === original.objectives[index]);
            objectives.forEach((title, index) => {
              const key = planningDigest([plan.weekId, index, title]);
              if (
                plan.objectiveDetails!.some((item) => item.importKey === key) ||
                exactLegacyRepeat
              )
                return;
              const id = 'objective:' + index,
                resolution = command.resolutions?.find((entry) => entry.id === id);
              if ((original?.objectives.length || existingWeeklyGoals.length) && !resolution) {
                result.issues.push({
                  code: 'IDENTITY_CONFLICT',
                  id,
                  message:
                    'Objective ' +
                    (index + 1) +
                    ' has no reliable source ID. Choose Add as new or Preserve existing; titles are never used for matching.',
                });
                return;
              }
              if (resolution?.action === 'preserve') {
                result.changes.push(
                  'Keep existing objectives; skip incoming objective ' + (index + 1) + '.',
                );
                return;
              }
              plan.objectiveDetails!.push({
                id: 'o-' + key.slice(0, 32),
                title,
                description: '',
                deliverable: '',
                goalId: null,
                validatedAt: null,
                firstValidatedAt: null,
                importKey: key,
              });
              result.changes.push('Add explicitly identified imported objective: ' + title);
            });
          }
        }
        result.selectedWeekId = plan.weekId;
        (command.plan?.objectives ?? []).forEach((input, index) => objective(plan, input, index));
        result.changes.push(
          original
            ? 'Merge while preserving manual records, history and existing capacity.'
            : 'Import a new week using the unchanged JSON contract.',
        );
        break;
      }
    }

    for (const adjustment of command.workload ?? []) {
      const plan =
        result.plans.get(adjustment.weekId) ??
        remember(
          (await this.repository.recordByWeek(adjustment.weekId, session, research)) ??
            (() => {
              throw new NotFoundException('Workload adjustment week not found.');
            })(),
        );
      const original = result.originals.get(plan.weekId);
      if (original)
        assertPlanVersion(
          original,
          adjustment.editVersion ??
            (source?.weekId === plan.weekId ? command.editVersion : undefined),
        );
      if (adjustment.capacityMinutes !== undefined)
        plan.capacityMinutes = adjustment.capacityMinutes;
      const seen = new Set<string>();
      for (const entry of adjustment.estimates ?? []) {
        if (seen.has(entry.taskId))
          throw new BadRequestException('An estimate adjustment may mention a task only once.');
        seen.add(entry.taskId);
        const task = plan.tasks.find((item) => item.id === entry.taskId);
        if (!task) throw new BadRequestException('Workload adjustment references a missing task.');
        this.protect(task, entry);
        task.estimatedMinutes = entry.estimatedMinutes;
      }
      result.changes.push(
        'Apply confirmed workload adjustments atomically for ' +
          plan.weekId +
          '. XP rewards are preserved.',
      );
    }
    for (const plan of result.plans.values()) {
      plan.updatedAt = now;
      plan.objectives = plan.objectiveDetails!.map((item) => item.title);
      if (
        plan.tasks.length > 200 ||
        plan.objectives.length > 20 ||
        new Set(plan.tasks.map((item) => item.id)).size !== plan.tasks.length ||
        new Set(plan.objectiveDetails!.map((item) => item.id)).size !==
          plan.objectiveDetails!.length
      )
        throw new BadRequestException(
          'Use at most 200 uniquely identified tasks and 20 uniquely identified objectives per week.',
        );
      for (const task of plan.tasks) {
        if (
          task.objectiveId &&
          !plan.objectiveDetails!.some((item) => item.id === task.objectiveId)
        )
          throw new BadRequestException(
            'Choose an objective belonging to the destination week, or explicitly remove the objective association.',
          );
        if (
          task.date < plan.startDate ||
          task.date > plan.endDate ||
          calendarOrdinal(task.date) === null
        )
          throw new BadRequestException(
            'Every task must have a real date within its weekly period.',
          );
      }
      if ((plan.retiredTaskIds?.length ?? 0) > 2000)
        throw new ConflictException(
          'This week has reached its retired task identity limit; existing history must be preserved.',
        );
      const after = workload(plan),
        original = result.originals.get(plan.weekId),
        before = original ? workload(original) : null;
      if (
        after.overallocated &&
        (validFinal.has(plan.weekId) ||
          !before?.overallocated ||
          -after.remainingMinutes > -before.remainingMinutes)
      )
        result.issues.push({
          code: 'WORKLOAD_EXCEEDED',
          id: 'workload:' + plan.weekId,
          message:
            plan.weekId +
            ' exceeds capacity by ' +
            -after.remainingMinutes +
            ' minutes. Increase capacity or adjust eligible pending task estimates before confirming.',
        });
    }
    result.goalProjection = await this.planningGoals.project(
      command,
      result,
      session,
      now,
      research,
    );
    if (command.goalCheckpointLinks !== undefined) {
      const subject = result.goalProjection.subjectGoalId;
      if (!subject || !(await this.roadmapRepository.state(session, research)))
        throw new ConflictException('Upgrade the roadmap before changing checkpoint links.');
      const levels = await this.roadmapRepository.list(session, research);
      const selected = new Set(
        command.goalCheckpointLinks.map((link) => link.levelId + ':' + link.checkpointIdentity),
      );
      if (
        selected.size !== command.goalCheckpointLinks.length ||
        command.goalCheckpointLinks.some(
          (link) =>
            !levels.some(
              (level) =>
                level.id === link.levelId &&
                level.checkpoints.some((cp) => cp.checkpointIdentity === link.checkpointIdentity),
            ),
        )
      )
        throw new BadRequestException('Select existing checkpoints in this workspace once.');
      result.checkpointLinks = [];
      for (const level of levels)
        for (const cp of level.checkpoints) {
          const had = cp.goalIds?.includes(subject) ?? false,
            wants = selected.has(level.id + ':' + cp.checkpointIdentity);
          if (had === wants) continue;
          const goalIds = wants
            ? [...(cp.goalIds ?? []), subject]
            : (cp.goalIds ?? []).filter((id) => id !== subject);
          if (goalIds.length > 100)
            throw new BadRequestException('A checkpoint supports at most 100 goals.');
          result.checkpointLinks.push({
            levelNumber: level.levelNumber,
            checkpointId: cp.id,
            goalIds,
          });
        }
      if (result.checkpointLinks.length) result.changes.push('Save checkpoint links.');
    }
    if (command.importedPlan?.resourceImport) {
      result.resourceProjection = await this.resourceImport.project(
        command.importedPlan,
        result.plans,
        result.goalProjection.goals,
        command.resourceResolutions,
        session,
        research,
        result.goalProjection.importReview,
      );
      result.issues.push(...result.resourceProjection.issues);
    }
    return result;
  }

  private task(
    input: PlanningTaskDto,
    id: string,
    date?: string,
    research: ResearchContext = missingResearchScope(),
  ): StoredTask {
    requireResearchScope(research);

    const value = {
      id,
      date,
      title: input.title,
      description: input.description,
      estimatedMinutes: input.estimatedMinutes,
      xpReward: input.xpReward ?? suggestedXp(input.estimatedMinutes ?? 0),
      priority: input.priority ?? Priority.Medium,
      isOptional: input.isOptional ?? false,
      deliverable: input.deliverable ?? input.title,
    };
    if (
      validateSync(plainToInstance(ImportTaskDto, value), {
        whitelist: true,
        forbidNonWhitelisted: true,
      }).length ||
      !date ||
      calendarOrdinal(date) === null
    )
      throw new BadRequestException(
        'Use a title, real date, 1–1,440 estimated minutes, valid XP and supported task fields.',
      );
    return {
      ...value,
      date,
      title: value.title!,
      estimatedMinutes: value.estimatedMinutes!,
      priority: value.priority as Priority,
      deliverable: value.deliverable!,
      objectiveId: input.objectiveId ?? null,
      actualMinutes: 0,
      status: TaskStatus.Pending,
      completedAt: null,
      firstCompletedAt: null,
    };
  }
  private protect(task: StoredTask, input: { estimatedMinutes?: number; xpReward?: number }) {
    if (
      task.status !== TaskStatus.Pending &&
      ((input.estimatedMinutes !== undefined && input.estimatedMinutes !== task.estimatedMinutes) ||
        (input.xpReward !== undefined && input.xpReward !== task.xpReward))
    )
      throw new ConflictException({
        code: 'PROTECTED_TASK',
        message: 'Estimated duration and XP are editable only while a task is pending.',
      });
    if (task.firstCompletedAt && input.xpReward !== undefined && input.xpReward !== task.xpReward)
      throw new ConflictException({
        code: 'PROTECTED_XP',
        message:
          'A reopened task keeps its original reward because its completion history must be preserved.',
      });
  }
  private async unstarted(
    plan: WeeklyPlanRecord,
    tasks: StoredTask[],
    session: ClientSession,
    historyOnly = false,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    const reasons = tasks.some(
      (task) =>
        task.status !== TaskStatus.Pending ||
        task.actualMinutes > 0 ||
        task.firstCompletedAt ||
        task.completedAt,
    )
      ? ['Only pending, unstarted tasks without completion or actual-time history are eligible.']
      : [];
    reasons.push(
      ...(await this.references.blockers(
        tasks.map((task) => plan.weekId + ':' + task.id),
        session,
        historyOnly,
        research,
      )),
    );
    if (reasons.length)
      throw new ConflictException({
        code: 'PROTECTED_RECORD',
        message: reasons.join(' '),
        details: reasons,
      });
  }
  private confirmation(command: PlanningCommandDto, expected: string) {
    if (command.confirmation !== expected)
      throw new BadRequestException('Explicit confirmation is required: ' + expected + '.');
  }
}
