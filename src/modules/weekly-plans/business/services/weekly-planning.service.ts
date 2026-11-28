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
import { applicationRevision, applicationWrite } from '../../../../database/application-write';
import { ApplicationClock } from '../../../../common/application-clock';
import { AchievementsService } from '../../../achievements/business/services/achievements.service';
import { GoalsService } from '../../../goals/business/services/goals.service';
import { GoalStatus } from '../../../goals/persistence/enums/goal.enums';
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
import { validatePlan, calendarOrdinal } from './plan-validation';
import {
  assertPlanVersion,
  DEFAULT_WEEKLY_CAPACITY,
  objectiveDetails,
  planVersion,
  planningDigest,
  suggestedXp,
  weeklyPeriod,
  workload,
} from './planning-rules';

export interface PlanningIssue {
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
  ) {}

  async context(date: string) {
    const period = weeklyPeriod(date);
    return this.connection.transaction(
      async (session) => {
        const plan = await this.repository.recordByWeek(period.weekId, session);
        return {
          ...period,
          defaultCapacityMinutes: DEFAULT_WEEKLY_CAPACITY,
          plan: plan ? this.repository.toResponse(plan) : null,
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

  async preview(input: PlanningCommandDto) {
    const command = this.checked(input);
    return this.connection.transaction(
      async (session) => {
        const revision = await applicationRevision(this.connection, session);
        const projection = await this.project(command, session);
        return {
          command,
          revision,
          digest: planningDigest({ command, revision }),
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
        };
      },
      { readConcern: { level: 'snapshot' } },
    );
  }

  async confirm(input: ConfirmPlanningDto) {
    const command = this.checked(input.command);
    if (
      !Number.isSafeInteger(input.revision) ||
      input.revision < 0 ||
      input.digest !== planningDigest({ command, revision: input.revision })
    )
      throw new ConflictException({
        code: 'STALE_PREVIEW',
        message: 'The planning draft changed. Review a fresh preview.',
      });
    return applicationWrite(this.connection, async (session) => {
      if ((await applicationRevision(this.connection, session)) !== input.revision + 1)
        throw new ConflictException({
          code: 'STALE_PREVIEW',
          message:
            'The workspace changed after this preview. Your draft is retained. Review the latest state before confirming again.',
        });
      const projection = await this.project(command, session);
      if (projection.issues.length)
        throw new ConflictException({
          code: projection.issues[0].code,
          message: projection.issues[0].message,
          details: projection.issues,
        });
      for (const plan of projection.plans.values())
        await this.repository.savePlanning(plan, session);
      for (const move of projection.moves)
        await this.references.migrate(move.oldRef, move.newRef, session);
      for (const id of projection.deleted) await this.repository.removePlanning(id, session);
      await this.applyGoals(projection, session);
      await this.achievements.evaluateCurrent(session);
      const plans = [];
      for (const plan of projection.plans.values()) {
        const saved = await this.repository.recordById(plan._id.toString(), session);
        plans.push(this.repository.toResponse(saved!));
      }
      return {
        plans,
        deletedPlanIds: projection.deleted,
        selectedWeekId: projection.selectedWeekId,
        changes: projection.changes,
      };
    });
  }

  private async project(command: PlanningCommandDto, session: ClientSession): Promise<Projection> {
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
      const saved = await this.repository.recordByWeek(period.weekId, session);
      if (saved) return remember(saved);
      const plan: WeeklyPlanRecord = {
        _id: new Types.ObjectId(),
        schemaVersion: 1,
        ...period,
        title: fields.title ?? 'Research week of ' + period.startDate,
        phase: fields.phase ?? '',
        theme: fields.theme ?? '',
        notes: fields.notes ?? '',
        capacityMinutes: fields.capacityMinutes ?? DEFAULT_WEEKLY_CAPACITY,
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
      const record = await this.repository.recordById(command.planId, session);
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
      const task = this.task(input, id, input.date ?? command.date);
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
        const exists = await this.repository.recordByWeek(period.weekId, session);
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
          (await this.references.rewarded(source!.weekId + ':' + old.id, session))
        )
          throw new ConflictException({
            code: 'PROTECTED_XP',
            message: 'This task has historical XP. Its reward is immutable even after reopening.',
          });
        Object.assign(old, this.task({ ...old, ...input }, old.id, old.date), {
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
        await this.unstarted(source!, [task], session, true);
        const date = requiredDate(command.date);
        const destination = await week(date, command.plan);
        const crossWeek = destination.weekId !== source!.weekId;
        const requestedObjective = command.task?.objectiveId;
        if (crossWeek && task.objectiveId && requestedObjective === undefined)
          throw new ConflictException(
            'Choose a destination objective or explicitly remove the old weekly objective association.',
          );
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
        if (requestedObjective !== undefined) task.objectiveId = requestedObjective;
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
        await this.unstarted(source!, [task], session);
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
        await this.unstarted(plan, plan.tasks, session);
        if (
          plan.objectiveDetails!.some(
            (item) => item.goalId || item.validatedAt || item.firstValidatedAt,
          ) ||
          (await this.references.relatedWeek(plan.weekId, session))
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
        if (!original || command.updateMetadata || command.importMode === 'metadata') {
          plan.title = imported.title;
          if (imported.notes !== undefined) plan.notes = imported.notes;
        }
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
                  (await this.references.rewarded(plan.weekId + ':' + existing.id, session)))) ||
              (input.date !== existing.date &&
                (existing.actualMinutes > 0 ||
                  !!existing.firstCompletedAt ||
                  (await this.references.blockers([plan.weekId + ':' + existing.id], session, true))
                    .length > 0));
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
            Object.assign(existing, input, history);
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
          const exactLegacyRepeat =
            !!original &&
            imported.objectives.length === original.objectives.length &&
            imported.objectives.every((title, index) => title === original.objectives[index]);
          imported.objectives.forEach((title, index) => {
            const key = planningDigest([plan.weekId, index, title]);
            if (plan.objectiveDetails!.some((item) => item.importKey === key) || exactLegacyRepeat)
              return;
            const id = 'objective:' + index,
              resolution = command.resolutions?.find((entry) => entry.id === id);
            if (original?.objectives.length && !resolution) {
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
          (await this.repository.recordByWeek(adjustment.weekId, session)) ??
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
    await this.checkGoalProposals(result, session);
    await this.checkTaskGoals(result, session);
    return result;
  }

  private task(input: PlanningTaskDto, id: string, date?: string): StoredTask {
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
  ) {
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
  private async checkGoalProposals(result: Projection, session: ClientSession) {
    for (const proposal of result.goalProposals) {
      const { input, plan, objective } = proposal;
      if (input.goalMode === 'create' && !input.newGoal)
        throw new BadRequestException(
          'Review the proposed Research Goal fields before creating it.',
        );
      if (input.goalMode === 'create')
        result.changes.push(
          'Create Research Goal: ' +
            input.newGoal!.title +
            '; explicitly link ' +
            (input.goalTaskIds?.length ?? 0) +
            ' contributing task(s). Validation remains independent.',
        );
      if (input.newGoal?.linkedTaskIds?.length)
        throw new BadRequestException(
          'Select contributing task links explicitly using the objective task selector.',
        );
      if (input.goalMode === 'existing') {
        const [goal] = await this.goals.byIds(input.goalId ? [input.goalId] : [], session);
        if (
          !goal ||
          (goal.status === GoalStatus.Archived &&
            (objective.goalId !== goal.id ||
              (input.goalTaskIds ?? []).some(
                (id) => !goal.linkedTaskIds.includes(plan.weekId + ':' + id),
              )))
        )
          throw new BadRequestException(
            'Choose a non-archived Research Goal for new links. Existing archived goal relationships may be preserved.',
          );
        result.changes.push(
          'Link objective to Research Goal: ' +
            goal.title +
            '. Add only selected contributions and preserve other task links.',
        );
      }
      if (
        (input.goalTaskIds ?? []).some(
          (id) => !plan.tasks.some((task) => task.id === id && task.objectiveId === objective.id),
        )
      )
        throw new BadRequestException(
          'Only tasks associated with this objective may be selected as its proposed goal contributions.',
        );
    }
  }
  private async checkTaskGoals(result: Projection, session: ClientSession) {
    if (!result.taskGoals.some((operation) => operation.replace || operation.goalIds.length))
      return;
    const goals = await this.goals.list({}, session);
    for (const operation of result.taskGoals) {
      const ref = operation.plan.weekId + ':' + operation.taskId;
      for (const id of operation.goalIds)
        if (!goals.some((goal) => goal.id === id))
          throw new BadRequestException(
            'A selected Research Goal no longer exists. Reload the goal choices.',
          );
      for (const goal of goals) {
        const had = goal.linkedTaskIds.includes(ref),
          selected = operation.goalIds.includes(goal.id);
        if (had === selected || (had && !selected && !operation.replace)) continue;
        if (goal.status === GoalStatus.Archived)
          throw new ConflictException(
            'An archived Research Goal link is protected. Reload the saved goal links before editing this task.',
          );
        result.changes.push(
          (selected
            ? 'Link task to Research Goal: '
            : 'Remove explicitly deselected task link from Research Goal: ') +
            goal.title +
            '. Other contributions are preserved.',
        );
      }
    }
  }
  private async applyGoals(result: Projection, session: ClientSession) {
    for (const { plan, objective, input } of result.goalProposals) {
      const refs = (input.goalTaskIds ?? []).map((id) => plan.weekId + ':' + id);
      if (input.goalMode === 'create') {
        const goal = await this.goals.create(
          { ...input.newGoal!, linkedTaskIds: refs, relatedWeekId: plan.weekId },
          session,
        );
        objective.goalId = goal.id;
      } else {
        const [goal] = await this.goals.byIds([input.goalId!], session);
        objective.goalId = goal.id;
        if (refs.some((ref) => !goal.linkedTaskIds.includes(ref)))
          await this.goals.edit(
            goal.id,
            { linkedTaskIds: [...new Set([...goal.linkedTaskIds, ...refs])] },
            session,
          );
      }
      await this.repository.savePlanning(plan, session);
    }
    if (result.taskGoals.length) {
      const goals = await this.goals.list({}, session);
      for (const { plan, taskId, goalIds, replace } of result.taskGoals) {
        const ref = plan.weekId + ':' + taskId;
        for (const id of goalIds)
          if (!goals.some((goal) => goal.id === id))
            throw new BadRequestException('Selected Research Goal no longer exists.');
        for (const goal of goals) {
          const had = goal.linkedTaskIds.includes(ref),
            selected = goalIds.includes(goal.id);
          if (had && !selected && !replace) continue;
          if (had === selected) continue;
          const linkedTaskIds = selected
            ? [...goal.linkedTaskIds, ref]
            : goal.linkedTaskIds.filter((id) => id !== ref);
          await this.goals.edit(goal.id, { linkedTaskIds }, session);
          goal.linkedTaskIds = linkedTaskIds;
        }
      }
    }
  }
}
