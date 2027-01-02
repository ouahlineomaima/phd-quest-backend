import { FocusState } from '../../../focus-sessions/persistence/enums/focus.enums';
import { GoalStatus, GoalType } from '../../../goals/persistence/enums/goal.enums';
import {
  challengePeriod,
  validateChallengeTarget,
  manualChallengeFields,
} from '../../../challenges/business/services/challenge-policy';
import { CHALLENGE_METRICS } from '../../../challenges/persistence/interfaces/challenge.interface';
import {
  goalContainsDate,
  validateGoalPeriod,
} from '../../../goals/business/services/goal-periods';
import { legacyObjectiveId } from '../../../goals/business/services/goal-migration';
import { TaskStatus } from '../../../weekly-plans/persistence/enums/task.enums';
import { RoadmapStatus } from '../../../roadmap/persistence/enums/roadmap.enums';
import { SkillSourceType } from '../../../research-skills/persistence/enums/skill.enums';
import {
  validateTopology,
  orderedLevels,
} from '../../../roadmap/business/services/flexible-roadmap';
import type { RoadmapLevel } from '../../../roadmap/persistence/interfaces/roadmap.interface';
import { isUtcInstant } from '../../../../common/backup-validation';
import { checkedBackupData } from './backup-record-types';
import type {
  BackupRecords,
  BackupTask,
  BackupEvent,
} from '../../persistence/interfaces/backup.interface';
import { SaveFocusSessionDto } from '../../../focus-sessions/api/dtos/focus-session.dto';
import { CHECKPOINT_IDENTITY } from '../../../../common/identifiers';
import { validateFocus } from '../../../focus-sessions/business/services/focus-validation';
import { validateTimerBackup } from '../../../focus-sessions/business/services/focus-backup-validation';
import { validateSkillsBackup } from '../../../research-skills/business/services/skills-backup-validation';
import { validateMeetingBackup } from '../../../supervisor-meetings/business/services/meeting-backup-validation';
import { validateResourcesBackup } from '../../../resources/business/services/resource-backup-validation';
import { BadRequestException, PayloadTooLargeException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { calendarOrdinal } from '../../../../common/calendar';
import { localDateAt } from '../../../../common/application-clock';
import { ImportPlanDto } from '../../../weekly-plans/api/dtos/import-plan.dto';
import { validatePlan } from '../../../weekly-plans/business/services/plan-validation';
import { streaks } from '../../../daily-activity/business/services/streaks';
import { ACHIEVEMENT_DEFINITIONS } from '../../../achievements/business/services/achievement-definitions';
import type { LegacyBackupFile } from '../../persistence/interfaces/backup.interface';
import {
  BACKUP_SECTIONS,
  OPTIONAL_BACKUP_SECTIONS,
  MAX_BACKUP_BYTES,
} from '../../persistence/interfaces/backup.interface';

// Dynamic JSON is checked field by field before cross-record traversal or schema hydration.
type Row = Record<string, unknown>;
function invalid(path: string, message: string): never {
  throw new BadRequestException({
    code: 'INVALID_BACKUP',
    message: 'Backup validation failed',
    details: [{ field: path, message }],
  });
}
function shape(
  value: unknown,
  required: readonly string[],
  optional: readonly string[],
  path: string,
): Row {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    invalid(path, 'Expected an object.');
  const row = value as Row;
  if (Object.keys(row).some((key) => !required.includes(key) && !optional.includes(key)))
    invalid(path, 'Unexpected fields are not allowed.');
  if (required.some((key) => !Object.hasOwn(row, key)))
    invalid(path, 'Required fields are missing.');
  return row;
}
function text(value: unknown, path: string, max: number, blank = false): string {
  if (typeof value !== 'string' || value.length > max || (!blank && !value.trim()))
    invalid(path, `Expected ${blank ? 'text' : 'nonblank text'} up to ${max} characters.`);
  return value;
}
function integer(value: unknown, path: string, min: number, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max)
    invalid(path, `Expected an integer from ${min} to ${max}.`);
  return value;
}
function oneOf(value: unknown, options: unknown[], path: string) {
  if (!options.includes(value)) invalid(path, 'Unsupported value.');
}
function boolean(value: unknown, path: string) {
  if (typeof value !== 'boolean') invalid(path, 'Expected true or false.');
}
function list<T>(value: T[], path: string, max?: number): T[];
function list(value: unknown, path: string, max?: number): unknown[];
function list(value: unknown, path: string, max = 100000): unknown[] {
  if (!Array.isArray(value) || value.length > max)
    invalid(path, `Expected an array of at most ${max} records.`);
  return value;
}
function id(value: unknown, path: string): string {
  if (typeof value !== 'string' || !/^[a-f0-9]{24}$/.test(value))
    invalid(path, 'Expected a stable lowercase record ID.');
  return value;
}
function date(value: unknown, path: string) {
  if (typeof value !== 'string' || calendarOrdinal(value) === null)
    invalid(path, 'Expected a real YYYY-MM-DD date.');
}
function timestamp(value: unknown, path: string, end: string, nullable = false): string | null {
  if (nullable && value === null) return null;
  if (!isUtcInstant(value, end))
    invalid(path, 'Expected an ISO UTC timestamp no later than the export.');
  return value;
}
function unique<T>(rows: T[], key: (row: T) => unknown, path: string) {
  const keys = rows.map(key);
  if (new Set(keys).size !== keys.length) invalid(path, 'Duplicate identifiers or unique keys.');
}
function history(row: { createdAt: unknown; updatedAt: unknown }, path: string, end: string) {
  timestamp(row.createdAt, path + '.createdAt', end);
  timestamp(row.updatedAt, path + '.updatedAt', end);
  if (String(row.createdAt) > String(row.updatedAt))
    invalid(path, 'Creation must not follow the last update.');
}
function interval(
  value: string | null,
  row: { createdAt: unknown; updatedAt: unknown },
  path: string,
) {
  if (value && (value < String(row.createdAt) || value > String(row.updatedAt)))
    invalid(path, 'History falls outside record timestamps.');
}
export function backupDigest(backup: LegacyBackupFile) {
  return createHash('sha256').update(JSON.stringify(backup)).digest('hex');
}

export function validateBackup(input: unknown, timezone: string): LegacyBackupFile {
  if (Buffer.byteLength(JSON.stringify(input) ?? '', 'utf8') > MAX_BACKUP_BYTES)
    throw new PayloadTooLargeException('Backup JSON must be at most 20 MiB.');
  const file = shape(
    input,
    ['application', 'schemaVersion', 'exportedAt', 'settings', 'counts', 'data'],
    [],
    'backup',
  );
  oneOf(file.application, ['phd-quest'], 'application');
  oneOf(file.schemaVersion, [1, 2], 'schemaVersion');
  timestamp(file.exportedAt, 'exportedAt', new Date().toISOString());
  const end = text(file.exportedAt, 'exportedAt', 30);
  const settings = shape(file.settings, ['timezone', 'weeklyBaselineMinutes'], [], 'settings');
  if (settings.timezone !== timezone)
    invalid(
      'settings.timezone',
      'Backup timezone must match the configured application timezone before restoration.',
    );
  oneOf(settings.weeklyBaselineMinutes, [360], 'settings.weeklyBaselineMinutes');
  const optionalSections: readonly string[] = OPTIONAL_BACKUP_SECTIONS;
  const requiredSections = BACKUP_SECTIONS.filter((section) => !optionalSections.includes(section));
  const counts = shape(file.counts, requiredSections, optionalSections, 'counts');
  const dataInput = shape(file.data, requiredSections, optionalSections, 'data');
  for (const section of optionalSections)
    if (Object.hasOwn(counts, section) !== Object.hasOwn(dataInput, section))
      invalid(section, 'Both data and its count must be present together.');
  for (const section of BACKUP_SECTIONS) {
    if (optionalSections.includes(section) && !Object.hasOwn(dataInput, section)) continue;
    const rows = list(dataInput[section], 'data.' + section);
    integer(counts[section], 'counts.' + section, 0);
    if (counts[section] !== rows.length)
      invalid('counts.' + section, 'Count does not match the records.');
    for (const row of rows)
      id(row && typeof row === 'object' && 'id' in row ? row.id : undefined, section + '.id');
    unique(
      rows,
      (row) => (row && typeof row === 'object' && 'id' in row ? row.id : undefined),
      section,
    );
  }
  const data = checkedBackupData(dataInput);
  for (const challenge of data.challenges ?? []) {
    oneOf(challenge.metric, [...CHALLENGE_METRICS], 'challenges.metric');
    oneOf(
      challenge.status,
      ['upcoming', 'active', 'completed', 'expired', 'cancelled'],
      'challenges.status',
    );
    oneOf(challenge.tier, ['personal', 'bronze', 'silver', 'gold'], 'challenges.tier');
    validateChallengeTarget(challenge.metric, challenge.target);
    manualChallengeFields({
      metric: challenge.metric,
      target: challenge.manualMode === 'simple' ? undefined : challenge.target,
      manualMode: challenge.manualMode,
      manualUnit: challenge.manualUnit,
    });
    if (challenge.manualMode === 'simple' && challenge.target !== 1)
      invalid('challenges', 'Simple completion uses a target of one.');
    challengePeriod(challenge.startDate, challenge.deadline, challenge.timezone);
    if (
      !Number.isFinite(challenge.progress) ||
      challenge.progress < 0 ||
      challenge.progress > challenge.target ||
      !Number.isInteger(challenge.evidenceCount) ||
      challenge.evidenceCount < 0 ||
      ![0, 1, 2, 3].includes(challenge.prospectiveFreezes)
    )
      invalid('challenges', 'Invalid challenge counters.');
    timestamp(challenge.createdAt, 'challenges.createdAt', end);
    timestamp(challenge.updatedAt, 'challenges.updatedAt', end);
  }
  const flexible = file.schemaVersion === 2;
  if (flexible) {
    if (data.roadmapState?.length !== 1)
      invalid('roadmapState', 'Version 2 requires exactly one roadmap state.');
    const state = data.roadmapState[0];
    shape(
      state,
      ['id', 'modelVersion', 'years', 'nextLevelNumber'],
      ['defenseTargetDate', 'defenseTargetChangedAt'],
      'roadmapState',
    );
    if (state.defenseTargetDate != null)
      date(state.defenseTargetDate, 'roadmapState.defenseTargetDate');
    if (state.defenseTargetChangedAt !== undefined)
      timestamp(state.defenseTargetChangedAt, 'roadmapState.defenseTargetChangedAt', end);
    for (const year of list(state.years, 'roadmapState.years', 20))
      shape(year, ['id', 'title', 'order'], ['islandStyle'], 'roadmapState.years');
    validateTopology(data.roadmapLevels as unknown as RoadmapLevel[], state);
  } else if (data.roadmapState?.length)
    invalid('roadmapState', 'Roadmap state requires backup version 2.');
  const plans = new Map<string, BackupRecords['weeklyPlans']>(),
    tasks = new Map<string, BackupTask>(),
    taskSources = new Map<string, string>();
  unique(data.weeklyPlans, (row) => row.weekId, 'weeklyPlans.weekId');
  for (const row of data.weeklyPlans) {
    shape(
      row,
      [
        'id',
        'schemaVersion',
        'weekId',
        'startDate',
        'endDate',
        'title',
        'objectives',
        'tasks',
        'createdAt',
        'updatedAt',
      ],
      [
        'notes',
        'capacityMinutes',
        'phase',
        'theme',
        'objectiveDetails',
        'retiredTaskIds',
        'goalMigrationVersion',
        'objectiveGoalMappings',
        'importedGoalMappings',
        'review',
      ],
      'weeklyPlans',
    );
    history(row, 'weeklyPlans', end);
    text(row.title, 'weeklyPlans.title', 160);
    if (row.review !== undefined) validateWeeklyReview(row.review, row, end);
    if (row.notes !== undefined) text(row.notes, 'weeklyPlans.notes', 5000, true);
    if (row.capacityMinutes !== undefined)
      integer(row.capacityMinutes, 'weeklyPlans.capacityMinutes', 0, 10080);
    if (row.phase !== undefined) text(row.phase, 'weeklyPlans.phase', 160, true);
    if (row.theme !== undefined) text(row.theme, 'weeklyPlans.theme', 300, true);
    list(row.objectives, 'weeklyPlans.objectives', 20).forEach((value) =>
      text(value, 'weeklyPlans.objectives', 300),
    );
    const objectiveIds = new Set<string>();
    if (row.objectiveDetails !== undefined) {
      const objectives = list(row.objectiveDetails, 'weeklyPlans.objectiveDetails', 20);
      if (objectives.length !== row.objectives.length)
        invalid(
          'objectiveDetails',
          'Objective details must align with the existing objective list.',
        );
      objectives.forEach((objective, index) => {
        shape(
          objective,
          [
            'id',
            'title',
            'description',
            'deliverable',
            'goalId',
            'validatedAt',
            'firstValidatedAt',
          ],
          ['importKey'],
          'objectiveDetails',
        );
        if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(objective.id) || objectiveIds.has(objective.id))
          invalid('objectiveDetails.id', 'Use unique stable objective identities.');
        objectiveIds.add(objective.id);
        if (objective.title !== row.objectives[index])
          invalid(
            'objectiveDetails.title',
            'Objective titles must match their ordered projection.',
          );
        text(objective.description, 'objectiveDetails.description', 2000, true);
        text(objective.deliverable, 'objectiveDetails.deliverable', 500, true);
        if (objective.goalId !== null && !data.goals.some((goal) => goal.id === objective.goalId))
          invalid('objectiveDetails.goalId', 'Linked Research Goal is missing.');
        if (objective.importKey !== undefined && !/^[a-f0-9]{64}$/.test(objective.importKey))
          invalid('objectiveDetails.importKey', 'Invalid import identity.');
        const validated = timestamp(
            objective.validatedAt,
            'objectiveDetails.validatedAt',
            end,
            true,
          ),
          first = timestamp(
            objective.firstValidatedAt,
            'objectiveDetails.firstValidatedAt',
            end,
            true,
          );
        interval(validated, row, 'objectiveDetails.validatedAt');
        interval(first, row, 'objectiveDetails.firstValidatedAt');
        if (validated && (!first || first > validated))
          invalid('objectiveDetails', 'Objective validation history is inconsistent.');
      });
    }
    if (row.retiredTaskIds !== undefined) {
      const retired = list(row.retiredTaskIds, 'weeklyPlans.retiredTaskIds', 2000);
      unique(retired, (value) => value, 'weeklyPlans.retiredTaskIds');
      if (
        retired.some(
          (id) =>
            !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(id) || row.tasks.some((task) => task.id === id),
        )
      )
        invalid(
          'weeklyPlans.retiredTaskIds',
          'Retired identities must be valid and distinct from current tasks.',
        );
    }
    const imported: Record<string, unknown> = { ...row };
    delete imported.id;
    delete imported.createdAt;
    delete imported.updatedAt;
    for (const field of [
      'capacityMinutes',
      'phase',
      'theme',
      'objectiveDetails',
      'retiredTaskIds',
      'goalMigrationVersion',
      'objectiveGoalMappings',
      'importedGoalMappings',
      'review',
    ])
      delete imported[field];
    // Objective arrays are checked above. Empty manual plans are valid backups;
    // the unchanged external import contract still requires at least one objective.
    if (!row.objectives.length) imported.objectives = ['Validated separately'];
    imported.tasks = list(row.tasks, 'weeklyPlans.tasks', 200).map((task) => {
      shape(
        task,
        [
          'id',
          'date',
          'title',
          'estimatedMinutes',
          'xpReward',
          'priority',
          'isOptional',
          'deliverable',
          'actualMinutes',
          'status',
          'completedAt',
          'firstCompletedAt',
        ],
        ['description', 'objectiveId'],
        'tasks',
      );
      text(task.title, 'tasks.title', 160);
      text(task.deliverable, 'tasks.deliverable', 500);
      if (task.description !== undefined) text(task.description, 'tasks.description', 2000, true);
      if (task.objectiveId != null && !objectiveIds.has(task.objectiveId))
        invalid('tasks.objectiveId', 'Linked weekly objective is missing.');
      integer(task.actualMinutes, 'tasks.actualMinutes', 0, 1440);
      oneOf(task.status, Object.values(TaskStatus), 'tasks.status');
      const first = timestamp(task.firstCompletedAt, 'tasks.firstCompletedAt', end, true),
        completed = timestamp(task.completedAt, 'tasks.completedAt', end, true);
      interval(first, row, 'tasks.firstCompletedAt');
      interval(completed, row, 'tasks.completedAt');
      if (
        (task.status === TaskStatus.Completed) !== (completed !== null) ||
        (completed && (!first || first > completed)) ||
        (!first &&
          task.actualMinutes !== 0 &&
          !(data.focusSessions ?? []).some(
            (focus) =>
              focus.taskRef === row.weekId + ':' + task.id &&
              focus.applicationMode === 'task-actual' &&
              focus.appliedAt,
          ))
      )
        invalid('tasks', 'Completion state, first completion and recorded time are inconsistent.');
      const source = row.weekId + ':' + task.id;
      tasks.set(source, task);
      taskSources.set(source, row.id);
      const { actualMinutes, status, completedAt, firstCompletedAt, objectiveId, ...fields } = task;
      return fields;
    });
    const dto = plainToInstance(ImportPlanDto, imported);
    if (validateSync(dto, { whitelist: true, forbidNonWhitelisted: true }).length)
      invalid('weeklyPlans', 'Plan fields do not match the weekly-plan contract.');
    validatePlan(dto);
    plans.set(row.id, row);
  }
  unique(
    data.xpTransactions,
    (row) => row.sourceType + ':' + row.sourceId,
    'xpTransactions.source',
  );
  const rewards = new Map<string, BackupRecords['xpTransactions']>();
  for (const row of data.xpTransactions) {
    shape(
      row,
      ['id', 'sourceType', 'sourceId', 'amount', 'awardedAt', 'description', 'metadata'],
      [],
      'xpTransactions',
    );
    oneOf(row.sourceType, ['task_completion'], 'xpTransactions.sourceType');
    text(row.sourceId, 'xpTransactions.sourceId', 100);
    integer(row.amount, 'xpTransactions.amount', 1, 1000);
    timestamp(row.awardedAt, 'xpTransactions.awardedAt', end);
    text(row.description, 'xpTransactions.description', 1000);
    const meta = shape(row.metadata, ['planId', 'weekId', 'taskId'], [], 'xpTransactions.metadata');
    const plan = plans.get(id(meta.planId, 'xpTransactions.metadata.planId')),
      task = tasks.get(row.sourceId);
    if (
      !plan ||
      !task ||
      taskSources.get(row.sourceId) !== meta.planId ||
      plan.weekId !== meta.weekId ||
      row.sourceId !==
        text(meta.weekId, 'xpTransactions.metadata.weekId', 10) +
          ':' +
          text(meta.taskId, 'xpTransactions.metadata.taskId', 80) ||
      row.amount !== task.xpReward ||
      row.awardedAt !== task.firstCompletedAt
    )
      invalid(
        'xpTransactions',
        'Reward must match its plan, task, configured reward and first completion.',
      );
    rewards.set(row.sourceId, row);
  }
  for (const [source, task] of tasks)
    if (task.firstCompletedAt && task.xpReward > 0 && !rewards.has(source))
      invalid(
        'xpTransactions',
        'A completed rewarded task is missing its immutable XP transaction.',
      );
  const events: BackupEvent[] = [],
    bySource = new Map<string, BackupEvent[]>();
  unique(data.dailyActivity, (row) => row.date, 'dailyActivity.date');
  for (const row of data.dailyActivity) {
    shape(
      row,
      ['id', 'date', 'taskCompletionCount', 'firstActivityAt', 'lastActivityAt', 'events'],
      [],
      'dailyActivity',
    );
    date(row.date, 'dailyActivity.date');
    integer(row.taskCompletionCount, 'dailyActivity.taskCompletionCount', 1);
    timestamp(row.firstActivityAt, 'dailyActivity.firstActivityAt', end);
    timestamp(row.lastActivityAt, 'dailyActivity.lastActivityAt', end);
    const dayEvents = list(row.events, 'dailyActivity.events');
    if (dayEvents.length !== row.taskCompletionCount)
      invalid('dailyActivity', 'Activity count must match completion events.');
    for (const event of dayEvents) {
      shape(
        event,
        ['eventId', 'sourceId', 'planId', 'taskId', 'occurredAt'],
        [],
        'dailyActivity.events',
      );
      text(event.eventId, 'events.eventId', 100);
      text(event.sourceId, 'events.sourceId', 100);
      text(event.taskId, 'events.taskId', 64);
      timestamp(event.occurredAt, 'events.occurredAt', end);
      const task = tasks.get(event.sourceId),
        plan = plans.get(event.planId);
      if (
        !task ||
        !plan ||
        taskSources.get(event.sourceId) !== event.planId ||
        event.sourceId !== plan.weekId + ':' + event.taskId ||
        !task.firstCompletedAt ||
        event.occurredAt < task.firstCompletedAt ||
        event.occurredAt > plan.updatedAt ||
        localDateAt(new Date(event.occurredAt), timezone) !== row.date
      )
        invalid(
          'dailyActivity.events',
          'Completion event references or local calendar day are inconsistent.',
        );
      events.push(event);
      const group = bySource.get(event.sourceId) ?? [];
      group.push(event);
      bySource.set(event.sourceId, group);
    }
    const times = dayEvents.map((e) => e.occurredAt).sort();
    if (row.firstActivityAt !== times[0] || row.lastActivityAt !== times[times.length - 1])
      invalid('dailyActivity', 'Activity bounds must match the saved events.');
  }
  unique(events, (row) => row.eventId, 'dailyActivity.events.eventId');
  for (const [source, task] of tasks) {
    const times = (bySource.get(source) ?? []).map((e) => e.occurredAt).sort();
    if (
      task.firstCompletedAt &&
      (times[0] !== task.firstCompletedAt ||
        (task.status === TaskStatus.Completed && times[times.length - 1] !== task.completedAt))
    )
      invalid('tasks', 'Task completion timestamps must match immutable activity history.');
  }
  if (!flexible && ![0, 12, 13].includes(data.roadmapLevels.length))
    invalid(
      'roadmapLevels',
      'Twelve research levels, optionally preceded by Preparation Camp, are required.',
    );
  unique(data.roadmapLevels, (row) => row.levelNumber, 'roadmapLevels.levelNumber');
  unique(
    data.roadmapLevels
      .flatMap((level) => level.checkpoints)
      .filter((checkpoint) => !!checkpoint.checkpointIdentity),
    (checkpoint) => checkpoint.checkpointIdentity!,
    'checkpoints.checkpointIdentity',
  );
  const levels = flexible
    ? (orderedLevels(
        data.roadmapLevels as unknown as RoadmapLevel[],
        data.roadmapState![0],
      ) as unknown as typeof data.roadmapLevels)
    : [...data.roadmapLevels].sort((a, b) => a.levelNumber - b.levelNumber);
  const hasCamp = levels.some((level) => level.levelNumber === 0);
  const preparationPending = hasCamp && levels[0].status === RoadmapStatus.Current;
  let currentSeen = false;
  for (const [index, row] of levels.entries()) {
    shape(
      row,
      [
        'id',
        'levelNumber',
        'year',
        'title',
        'description',
        'objectives',
        'checkpoints',
        'status',
        'completedAt',
        'createdAt',
        'updatedAt',
      ],
      flexible
        ? [
            'yearTitle',
            'targetDate',
            'targetDateChangedAt',
            'phase',
            'yearId',
            'order',
            'needsRevalidation',
            'validationUpdatedAt',
            'firstCheckpointValidatedAt',
          ]
        : [
            'yearTitle',
            'needsRevalidation',
            'validationUpdatedAt',
            'firstCheckpointValidatedAt',
            'targetDate',
            'targetDateChangedAt',
          ],
      'roadmapLevels',
    );
    const number = index + (hasCamp ? 0 : 1);
    if (
      !flexible &&
      (row.levelNumber !== number ||
        row.year !== (number === 0 ? null : Math.floor((number - 1) / 4) + 1))
    )
      invalid('roadmapLevels', 'Fixed order and three-year structure are required.');
    if (row.yearTitle !== undefined) {
      if (!flexible && ![1, 5, 9].includes(row.levelNumber))
        invalid(
          'roadmapLevels.yearTitle',
          'Year headings belong on the first level of each research year.',
        );
      text(row.yearTitle, 'roadmapLevels.yearTitle', 160);
    }
    text(row.title, 'roadmapLevels.title', 160);
    if (row.targetDate != null) date(row.targetDate, 'roadmapLevels.targetDate');
    if (row.targetDateChangedAt !== undefined)
      timestamp(row.targetDateChangedAt, 'roadmapLevels.targetDateChangedAt', end);
    text(row.description, 'roadmapLevels.description', 3000, flexible);
    history(row, 'roadmapLevels', end);
    list(row.objectives, 'roadmapLevels.objectives', 20).forEach((v) =>
      text(v, 'roadmapLevels.objectives', 300),
    );
    const checkpoints = list(row.checkpoints, 'roadmapLevels.checkpoints', 100);
    unique(checkpoints, (c) => c.id, 'checkpoints.id');
    if (
      (!flexible || row.status === RoadmapStatus.Completed) &&
      !checkpoints.some((c) => c.mandatory === true)
    )
      invalid('checkpoints', 'A level must contain a mandatory checkpoint.');
    oneOf(row.status, Object.values(RoadmapStatus), 'roadmapLevels.status');
    timestamp(row.completedAt, 'roadmapLevels.completedAt', end, true);
    interval(row.completedAt, row, 'roadmapLevels.completedAt');
    if (row.needsRevalidation !== undefined) {
      boolean(row.needsRevalidation, 'roadmapLevels.needsRevalidation');
      if (row.status !== RoadmapStatus.Completed)
        invalid(
          'roadmapLevels.needsRevalidation',
          'Only historical completed levels can require revalidation.',
        );
    }
    if (row.validationUpdatedAt !== undefined) {
      timestamp(row.validationUpdatedAt, 'roadmapLevels.validationUpdatedAt', end);
      interval(row.validationUpdatedAt, row, 'roadmapLevels.validationUpdatedAt');
      if (
        row.status !== RoadmapStatus.Completed ||
        !row.completedAt ||
        row.validationUpdatedAt < row.completedAt
      )
        invalid(
          'roadmapLevels.validationUpdatedAt',
          'Validation updates must follow historical completion.',
        );
    }
    if (row.needsRevalidation && !row.validationUpdatedAt)
      invalid('roadmapLevels.needsRevalidation', 'The validation update date is required.');
    if (row.firstCheckpointValidatedAt !== undefined) {
      timestamp(row.firstCheckpointValidatedAt, 'roadmapLevels.firstCheckpointValidatedAt', end);
      interval(row.firstCheckpointValidatedAt, row, 'roadmapLevels.firstCheckpointValidatedAt');
    }
    if (number === 0) {
      if (
        row.status === RoadmapStatus.Locked ||
        (row.status === RoadmapStatus.Completed) !== !!row.completedAt
      )
        invalid('roadmapLevels', 'Preparation Camp is independently current or completed.');
    } else if (row.status === RoadmapStatus.Completed) {
      if (currentSeen || !row.completedAt)
        invalid('roadmapLevels', 'Completed levels must form a prefix.');
    } else {
      if (
        row.completedAt ||
        (row.status !== (currentSeen ? RoadmapStatus.Locked : RoadmapStatus.Current) &&
          !(preparationPending && !currentSeen && row.status === RoadmapStatus.Locked))
      )
        invalid('roadmapLevels', 'Only the next uncompleted level may be current.');
      currentSeen = true;
    }
    for (const checkpoint of checkpoints) {
      shape(
        checkpoint,
        ['id', 'title', 'mandatory', 'completed', 'validatedAt', 'firstValidatedAt', 'evidence'],
        ['description', 'goalIds', 'checkpointIdentity'],
        'checkpoints',
      );
      if (checkpoint.goalIds !== undefined) {
        const refs = list(checkpoint.goalIds, 'checkpoints.goalIds', 100);
        unique(refs, (value) => value, 'checkpoints.goalIds');
        for (const ref of refs) {
          id(ref, 'checkpoints.goalIds');
          if (!data.goals.some((goal) => goal.id === ref))
            invalid('checkpoints.goalIds', 'Linked goal is missing.');
        }
      }
      if (
        checkpoint.checkpointIdentity !== undefined &&
        (typeof checkpoint.checkpointIdentity !== 'string' ||
          !CHECKPOINT_IDENTITY.test(checkpoint.checkpointIdentity))
      )
        invalid('checkpoints.checkpointIdentity', 'Expected a checkpoint UUID.');
      text(checkpoint.id, 'checkpoints.id', 100);
      if (!/^[a-z0-9][a-z0-9_-]*$/.test(checkpoint.id))
        invalid('checkpoints.id', 'Use a stable checkpoint identifier.');
      text(checkpoint.title, 'checkpoints.title', 300);
      if (checkpoint.description !== undefined)
        text(checkpoint.description, 'checkpoints.description', 3000, true);
      text(checkpoint.evidence, 'checkpoints.evidence', 2000, true);
      boolean(checkpoint.completed, 'checkpoints.completed');
      boolean(checkpoint.mandatory, 'checkpoints.mandatory');
      const first = timestamp(
          checkpoint.firstValidatedAt,
          'checkpoints.firstValidatedAt',
          end,
          true,
        ),
        validated = timestamp(checkpoint.validatedAt, 'checkpoints.validatedAt', end, true);
      interval(first, row, 'checkpoints.firstValidatedAt');
      interval(validated, row, 'checkpoints.validatedAt');
      if (
        checkpoint.completed !== !!validated ||
        (validated && (!first || first > validated)) ||
        (row.status === RoadmapStatus.Locked && first && !preparationPending) ||
        (row.status === RoadmapStatus.Completed &&
          !row.needsRevalidation &&
          checkpoint.mandatory &&
          !checkpoint.completed) ||
        (row.completedAt && validated && validated > (row.validationUpdatedAt ?? row.completedAt))
      )
        invalid('checkpoints', 'Checkpoint history conflicts with research progression.');
    }
    if (
      number > 1 &&
      row.status === RoadmapStatus.Completed &&
      row.completedAt &&
      levels[index - 1].completedAt &&
      row.completedAt < levels[index - 1].completedAt!
    )
      invalid('roadmapLevels', 'Research completion dates must follow level order.');
  }
  for (const row of data.goals) {
    shape(
      row,
      [
        'id',
        'title',
        'description',
        'type',
        'status',
        'targetDate',
        'relatedWeekId',
        'relatedRoadmapLevel',
        'completedAt',
        'firstCompletedAt',
        'createdAt',
        'updatedAt',
      ],
      [
        'linkedTaskIds',
        'scope',
        'weekId',
        'month',
        'deliverable',
        'migrationSources',
        'legacyValidationOnly',
        'firstNativeCompletedAt',
        'relatedRoadmapLevelId',
      ],
      'goals',
    );
    if (row.linkedTaskIds !== undefined) {
      const refs = list(row.linkedTaskIds, 'goals.linkedTaskIds', 200);
      unique(refs, (value) => value, 'goals.linkedTaskIds');
      for (const ref of refs) {
        if (typeof ref !== 'string' || !tasks.has(ref))
          invalid(
            'goals.linkedTaskIds',
            'Linked task must exist using its full weekId:taskId identity.',
          );
      }
    }
    text(row.title, 'goals.title', 300);
    if (row.legacyValidationOnly !== undefined)
      boolean(row.legacyValidationOnly, 'goals.legacyValidationOnly');
    if (row.firstNativeCompletedAt !== undefined) {
      const native = timestamp(
        row.firstNativeCompletedAt,
        'goals.firstNativeCompletedAt',
        end,
        true,
      );
      interval(native, row, 'goals.firstNativeCompletedAt');
      if (row.legacyValidationOnly && native)
        invalid(
          'goals.firstNativeCompletedAt',
          'Legacy-only history cannot claim a native validation.',
        );
    }

    if (row.scope !== undefined) oneOf(row.scope, Object.values(GoalType), 'goals.scope');
    if (row.deliverable !== undefined) text(row.deliverable, 'goals.deliverable', 500, true);
    try {
      validateGoalPeriod(row);
    } catch {
      invalid(
        'goals.period',
        'Scoped goals require a canonical week or calendar month, with no conflicting period fields.',
      );
    }
    for (const ref of row.linkedTaskIds ?? [])
      if (!goalContainsDate(row, tasks.get(ref)!.date))
        invalid('goals.linkedTaskIds', 'A task lies outside this goal period.');
    if (row.migrationSources !== undefined) {
      const sources = list(row.migrationSources, 'goals.migrationSources', 1000);
      unique(
        sources,
        (source) => source.planId + ':' + source.objectiveId,
        'goals.migrationSources',
      );
      for (const source of sources) {
        shape(
          source,
          [
            'planId',
            'weekId',
            'objectiveId',
            'title',
            'description',
            'deliverable',
            'validatedAt',
            'firstValidatedAt',
            'originalGoalId',
            'taskIds',
          ],
          ['importKey'],
          'goals.migrationSources',
        );
        id(source.planId, 'migrationSource.planId');
        date(source.weekId, 'migrationSource.weekId');
        if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(source.objectiveId))
          invalid('migrationSource.objectiveId', 'Invalid historical objective identity.');
        text(source.title, 'migrationSource.title', 300);
        text(source.description, 'migrationSource.description', 2000, true);
        text(source.deliverable, 'migrationSource.deliverable', 500, true);
        const validated = timestamp(source.validatedAt, 'migrationSource.validatedAt', end, true),
          first = timestamp(source.firstValidatedAt, 'migrationSource.firstValidatedAt', end, true);
        if (validated && (!first || first > validated))
          invalid('migrationSource.history', 'Validation chronology is invalid.');
        if (source.originalGoalId !== null)
          id(source.originalGoalId, 'migrationSource.originalGoalId');
        const refs = list(source.taskIds, 'migrationSource.taskIds', 200);
        unique(refs, (ref) => ref, 'migrationSource.taskIds');
        if (refs.some((ref) => !/^\d{4}-\d{2}-\d{2}:[a-z0-9][a-z0-9_-]{0,63}$/.test(ref)))
          invalid('migrationSource.taskIds', 'Invalid historical task reference.');
        if (source.importKey !== undefined && !/^[a-f0-9]{64}$/.test(source.importKey))
          invalid('migrationSource.importKey', 'Invalid import identity.');
      }
    }
    text(row.description, 'goals.description', 2000, true);
    oneOf(row.type, Object.values(GoalType), 'goals.type');
    oneOf(row.status, Object.values(GoalStatus), 'goals.status');
    history(row, 'goals', end);
    if (row.targetDate !== null) date(row.targetDate, 'goals.targetDate');
    if (row.relatedWeekId !== null && !data.weeklyPlans.some((p) => p.weekId === row.relatedWeekId))
      invalid('goals.relatedWeekId', 'Related weekly plan is missing.');
    if (row.relatedRoadmapLevel !== null) {
      integer(row.relatedRoadmapLevel, 'goals.relatedRoadmapLevel', 0, flexible ? 999999999 : 12);
      if (!levels.some((level) => level.levelNumber === row.relatedRoadmapLevel))
        invalid('goals.relatedRoadmapLevel', 'Related roadmap level is missing.');
    }
    if (
      row.relatedRoadmapLevelId != null &&
      !levels.some(
        (level) =>
          level.id === row.relatedRoadmapLevelId && level.levelNumber === row.relatedRoadmapLevel,
      )
    )
      invalid(
        'goals.relatedRoadmapLevelId',
        'Stable roadmap context does not match the level alias.',
      );
    const first = timestamp(row.firstCompletedAt, 'goals.firstCompletedAt', end, true),
      completed = timestamp(row.completedAt, 'goals.completedAt', end, true);
    interval(first, row, 'goals.firstCompletedAt');
    interval(completed, row, 'goals.completedAt');
    if (
      (row.status === GoalStatus.Active && completed) ||
      (row.status === GoalStatus.Completed && !completed) ||
      (completed && (!first || first > completed))
    )
      invalid('goals', 'Goal completion history is inconsistent.');
  }
  for (const plan of data.weeklyPlans) {
    const importedMappings = list(
      plan.importedGoalMappings ?? [],
      'weeklyPlans.importedGoalMappings',
      200,
    );
    unique(importedMappings, (mapping) => mapping.sourceId, 'weeklyPlans.importedGoalMappings');
    for (const mapping of importedMappings) {
      shape(mapping, ['sourceId', 'goalId'], [], 'importedGoalMappings');
      if (
        !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(mapping.sourceId) ||
        !data.goals.some((goal) => goal.id === mapping.goalId)
      )
        invalid('importedGoalMappings', 'Imported goal identity must reference a preserved goal.');
    }
    if (plan.goalMigrationVersion === undefined && plan.objectiveGoalMappings === undefined)
      continue;
    integer(plan.goalMigrationVersion, 'weeklyPlans.goalMigrationVersion', 1, 1);
    const mappings = list(
      plan.objectiveGoalMappings ?? [],
      'weeklyPlans.objectiveGoalMappings',
      20,
    );
    const sources =
      plan.objectiveDetails?.map((objective) => objective.id) ??
      plan.objectives.map((title, index) => legacyObjectiveId(plan.weekId, index, title));
    unique(mappings, (mapping) => mapping.objectiveId, 'weeklyPlans.objectiveGoalMappings');
    if (mappings.length !== sources.length)
      invalid(
        'weeklyPlans.objectiveGoalMappings',
        'Every historical objective needs exactly one stable mapping.',
      );
    for (const mapping of mappings) {
      shape(mapping, ['objectiveId', 'goalId'], [], 'objectiveGoalMappings');
      const goal = data.goals.find((goal) => goal.id === mapping.goalId);
      if (
        !sources.includes(mapping.objectiveId) ||
        !goal?.migrationSources?.some(
          (source) =>
            source.planId === plan.id &&
            source.weekId === plan.weekId &&
            source.objectiveId === mapping.objectiveId,
        )
      )
        invalid(
          'objectiveGoalMappings',
          'A mapped goal or its matching historical provenance is missing.',
        );
    }
  }
  if (data.achievements.length > ACHIEVEMENT_DEFINITIONS.length)
    invalid('achievements', 'Only the supported achievement definitions are allowed.');
  unique(data.achievements, (row) => row.code, 'achievements.code');
  for (const row of data.achievements) {
    shape(
      row,
      [
        'id',
        'code',
        'title',
        'description',
        'icon',
        'category',
        'unlockedAt',
        'createdAt',
        'updatedAt',
      ],
      [],
      'achievements',
    );
    const definition = ACHIEVEMENT_DEFINITIONS.find((d) => d.code === row.code);
    if (
      !definition ||
      (['code', 'title', 'description', 'icon', 'category'] as const).some(
        (key) => row[key] !== definition[key],
      )
    )
      invalid('achievements', 'Unknown or altered achievement definition.');
    history(row, 'achievements', end);
    timestamp(row.unlockedAt, 'achievements.unlockedAt', end, true);
    interval(row.unlockedAt, row, 'achievements.unlockedAt');
    if (!row.unlockedAt) continue;
    const at = row.unlockedAt,
      eligibleEvents = events.filter((e) => e.occurredAt <= at);
    const conditions: Record<string, boolean> = {
      first_task: eligibleEvents.length > 0,
      ten_tasks: new Set(eligibleEvents.map((e) => e.sourceId)).size >= 10,
      hundred_xp:
        data.xpTransactions
          .filter((r) => r.awardedAt <= at)
          .reduce((sum, r) => sum + r.amount, 0) >= 100,
      seven_day_streak:
        streaks(
          eligibleEvents.map((e) => localDateAt(new Date(e.occurredAt), timezone)),
          localDateAt(new Date(at), timezone),
        ).longestStreak >= 7,
      first_plan: data.weeklyPlans.some((p) => p.createdAt <= at),
      // Replacement creates a new map after earlier unlocks. The unlock record remains historical evidence.
      first_checkpoint:
        (levels.some((l) => l.levelNumber > 0) &&
          levels.filter((l) => l.levelNumber > 0).every((l) => l.createdAt >= at)) ||
        levels
          .filter((l) => l.levelNumber > 0)
          .some(
            (l) =>
              (l.firstCheckpointValidatedAt && l.firstCheckpointValidatedAt <= at) ||
              l.checkpoints.some((c) => c.firstValidatedAt && c.firstValidatedAt <= at),
          ),
      first_level:
        (levels.some((l) => l.levelNumber > 0) &&
          levels.filter((l) => l.levelNumber > 0).every((l) => l.createdAt >= at)) ||
        levels.filter((l) => l.levelNumber > 0).some((l) => l.completedAt && l.completedAt <= at),
      first_goal: data.goals.some(
        (g) =>
          !g.legacyValidationOnly &&
          (g.firstNativeCompletedAt ?? g.firstCompletedAt) &&
          (g.firstNativeCompletedAt ?? g.firstCompletedAt)! <= at,
      ),
    };
    if (!conditions[row.code])
      invalid(
        'achievements.' + row.code,
        'Unlocked achievement is missing authoritative historical evidence.',
      );
  }
  const focus = data.focusSessions ?? [];
  unique(focus, (row) => row.sessionId, 'focusSessions.sessionId');
  for (const row of focus) {
    shape(
      row,
      [
        'id',
        'sessionId',
        'mode',
        'targetSeconds',
        'startedAt',
        'endedAt',
        'focusedSeconds',
        'taskRef',
        'taskTitle',
        'completionType',
        'appliedAt',
        'appliedMinutes',
        'createdAt',
        'updatedAt',
      ],
      [
        'state',
        'kind',
        'activeSlot',
        'confirmedMilliseconds',
        'intervalStartedAt',
        'lastHeartbeatAt',
        'leaseUntil',
        'activityUntil',
        'ownerId',
        'ownerToken',
        'heartbeatSequence',
        'recovered',
        'timerPolicy',
        'discardedAt',
        'effectiveSeconds',
        'applicationMode',
        'actualMinutesBefore',
        'actualMinutesAfter',
        'break',
        'breakPolicy',
        'breakNotifiedAt',
      ],
      'focusSessions',
    );
    history(row, 'focusSessions', end);
    timestamp(row.startedAt, 'focusSessions.startedAt', end);
    timestamp(
      row.endedAt,
      'focusSessions.endedAt',
      end,
      !!row.state && row.state !== FocusState.Stopped,
    );
    if (
      !row.state &&
      [
        'kind',
        'activeSlot',
        'confirmedMilliseconds',
        'intervalStartedAt',
        'lastHeartbeatAt',
        'leaseUntil',
        'activityUntil',
        'ownerId',
        'ownerToken',
        'heartbeatSequence',
        'recovered',
        'timerPolicy',
        'break',
        'breakPolicy',
        'breakNotifiedAt',
      ].some((key) => Object.hasOwn(row, key))
    )
      invalid('focusSessions', 'Lifecycle metadata requires a complete timer state.');
    if (row.state) validateTimerBackup(row, end);
    else validateFocus(plainToInstance(SaveFocusSessionDto, row), new Date(end));
    if (!row.state && row.endedAt! > row.createdAt)
      invalid('focusSessions', 'A session cannot be created before it ends.');
    if (row.taskRef !== null) text(row.taskTitle, 'focusSessions.taskTitle', 160);
    else if (row.taskTitle !== null)
      invalid('focusSessions.taskTitle', 'Unlinked sessions have no task snapshot.');
    timestamp(row.appliedAt, 'focusSessions.appliedAt', end, true);
    interval(row.appliedAt, row, 'focusSessions.appliedAt');
    if (row.discardedAt !== undefined) {
      timestamp(row.discardedAt, 'focusSessions.discardedAt', end);
      interval(row.discardedAt, row, 'focusSessions.discardedAt');
      if (!row.endedAt || row.appliedAt)
        invalid('focusSessions', 'Discarded timers must be stopped and unapplied.');
    }
    integer(row.appliedMinutes, 'focusSessions.appliedMinutes', 0, 10080);
    if (
      row.appliedAt
        ? !row.taskRef ||
          !tasks.has(row.taskRef) ||
          (row.applicationMode !== 'task-actual' && row.appliedMinutes < 1) ||
          row.appliedMinutes !== Math.floor((row.effectiveSeconds ?? row.focusedSeconds) / 60)
        : row.appliedMinutes !== 0
    )
      invalid(
        'focusSessions',
        'Applied time must reference an existing task exactly once with the floored session minutes.',
      );
    if (
      row.applicationMode === undefined &&
      (row.actualMinutesBefore !== undefined || row.actualMinutesAfter !== undefined)
    )
      invalid('focusSessions', 'Task-time totals require application provenance.');
    if (row.applicationMode !== undefined || row.effectiveSeconds !== undefined) {
      if (row.effectiveSeconds !== undefined) {
        integer(row.effectiveSeconds, 'focusSessions.effectiveSeconds', 0, 86400);
        if (row.effectiveSeconds % 60) invalid('focusSessions', 'Corrections use whole minutes.');
      }
      if (row.applicationMode !== undefined) {
        if (
          row.applicationMode !== 'task-actual' ||
          !row.appliedAt ||
          row.effectiveSeconds === undefined
        )
          invalid('focusSessions', 'Invalid task-time application provenance.');
        integer(row.actualMinutesBefore, 'focusSessions.actualMinutesBefore', 0, 1440);
        integer(row.actualMinutesAfter, 'focusSessions.actualMinutesAfter', 0, 1440);
        if (row.actualMinutesAfter !== row.actualMinutesBefore! + row.appliedMinutes)
          invalid('focusSessions', 'Task-time provenance is inconsistent.');
      } else if (row.appliedAt)
        invalid('focusSessions', 'A corrected applied session needs provenance.');
    }
  }
  if (focus.filter((row) => row.activeSlot === 'workspace').length > 1)
    invalid('focusSessions', 'Only one active workspace timer is allowed.');
  validateMeetingBackup(data, end);
  validateSkillsBackup(data, end);
  const checkpointContext = (
    alias: number,
    checkpointId: string,
    identity: string | undefined,
    levelId: string | undefined,
  ) => {
    if (!levelId) return;
    id(levelId, 'checkpoint.levelId');
    const level = levels.find((row) => row.levelNumber === alias),
      root = levels.find((row) => row.id === levelId);
    if (
      (root && root.levelNumber !== alias) ||
      (identity &&
        level?.checkpoints.some(
          (cp) => cp.id === checkpointId && cp.checkpointIdentity === identity,
        ) &&
        level.id !== levelId)
    )
      invalid('checkpoint.levelId', 'Stable level identity contradicts its checkpoint reference.');
  };
  for (const meeting of data.supervisorMeetings ?? [])
    for (const ref of meeting.checkpointRefs)
      checkpointContext(ref.levelNumber, ref.checkpointId, ref.checkpointIdentity, ref.levelId);
  for (const skill of data.researchSkills ?? [])
    for (const link of skill.associations)
      if (link.sourceType === SkillSourceType.RoadmapCheckpoint) {
        const [alias, checkpointId] = link.sourceId.split(':');
        checkpointContext(Number(alias), checkpointId, link.checkpointIdentity, link.levelId);
      }
  validateResourcesBackup(data, end);
  return file as unknown as LegacyBackupFile;
}

function validateWeeklyReview(
  value: unknown,
  plan: { createdAt: unknown; updatedAt: unknown },
  end: string,
) {
  const path = 'weeklyPlans.review';
  const row = shape(
    value,
    [
      'revision',
      'status',
      'reflections',
      'satisfaction',
      'createdAt',
      'updatedAt',
      'completedAt',
      'snapshot',
    ],
    [],
    path,
  );
  integer(row.revision, path + '.revision', 1);
  oneOf(row.status, ['draft', 'completed'], path + '.status');
  history(row as { createdAt: unknown; updatedAt: unknown }, path, end);
  interval(String(row.createdAt), plan, path);
  interval(String(row.updatedAt), plan, path);
  const fields = ['wentWell', 'challenges', 'learned', 'estimates', 'improvements'];
  const reflections = shape(row.reflections, fields, [], path + '.reflections');
  for (const field of fields) text(reflections[field], path + '.reflections.' + field, 2000, true);
  if (row.satisfaction !== null) integer(row.satisfaction, path + '.satisfaction', 1, 5);
  if (row.status === 'draft') {
    if (row.completedAt !== null || row.snapshot !== null)
      invalid(path, 'Drafts cannot have a completed summary.');
    return;
  }
  const completedAt = timestamp(row.completedAt, path + '.completedAt', end);
  interval(completedAt, row as { createdAt: unknown; updatedAt: unknown }, path);
  const summary = shape(
    row.snapshot,
    [
      'totalTasks',
      'completedTasks',
      'earnedXp',
      'totalGoals',
      'validatedGoals',
      'estimatedMinutes',
      'actualMinutes',
      'activeDays',
    ],
    [],
    path + '.snapshot',
  );
  for (const field of [
    'totalTasks',
    'completedTasks',
    'earnedXp',
    'totalGoals',
    'validatedGoals',
    'activeDays',
  ])
    integer(summary[field], path + '.snapshot.' + field, 0);
  for (const field of ['estimatedMinutes', 'actualMinutes'])
    if (
      typeof summary[field] !== 'number' ||
      !Number.isFinite(summary[field]) ||
      Number(summary[field]) < 0
    )
      invalid(path, 'Invalid workload duration.');
  if (
    Number(summary.completedTasks) > Number(summary.totalTasks) ||
    Number(summary.validatedGoals) > Number(summary.totalGoals) ||
    Number(summary.activeDays) > 7
  )
    invalid(path, 'Invalid completed summary counts.');
}
