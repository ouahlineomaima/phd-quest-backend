import { createHash } from 'node:crypto';
import { GoalStatus, GoalType } from '../../persistence/enums/goal.enums';
import type { LegacyObjectiveSource } from '../../persistence/interfaces/goal.interface';
import type { BackupRecords } from '../../../backup/persistence/interfaces/backup.interface';
import { goalContainsDate, validateGoalPeriod } from './goal-periods';
type Plan = BackupRecords['weeklyPlans'];
type Goal = BackupRecords['goals'];
export interface GoalMigrationReport {
  objectives: number;
  independent: number;
  linked: number;
  validated: number;
  historical: number;
  taskAssociations: number;
  created: number;
  reused: number;
  changedPlans: number;
  changedGoals: number;
  conflicts: { source: string; reason: string }[];
  mappings: {
    planId: string;
    weekId: string;
    objectiveId: string;
    goalId: string;
    reused: boolean;
  }[];
}
export function legacyObjectiveId(weekId: string, index: number, title: string): string {
  return (
    'o-' +
    createHash('sha256')
      .update(JSON.stringify([weekId, index, title]))
      .digest('hex')
      .slice(0, 32)
  );
}
export function migrateObjectives(
  input: { weeklyPlans: Plan[]; goals: Goal[] },
  checkTaskReferences = true,
) {
  const weeklyPlans = structuredClone(input.weeklyPlans),
    goals = structuredClone(input.goals);
  const report: GoalMigrationReport = {
    objectives: 0,
    independent: 0,
    linked: 0,
    validated: 0,
    historical: 0,
    taskAssociations: 0,
    created: 0,
    reused: 0,
    changedPlans: 0,
    changedGoals: 0,
    conflicts: [],
    mappings: [],
  };
  const changedGoals = new Set<string>(),
    originalGoalUses = new Map<string, number>();
  const tasks = new Map(
    weeklyPlans.flatMap((plan) =>
      plan.tasks.map((task) => [plan.weekId + ':' + task.id, task] as const),
    ),
  );
  for (const goal of goals) {
    try {
      validateGoalPeriod(goal);
    } catch {
      report.conflicts.push({
        source: goal.id,
        reason: 'An existing goal has an invalid explicit period.',
      });
    }
    for (const ref of checkTaskReferences ? (goal.linkedTaskIds ?? []) : []) {
      const task = tasks.get(ref);
      if (!task)
        report.conflicts.push({
          source: goal.id,
          reason: 'An existing goal has a missing task reference: ' + ref,
        });
      else if (!goalContainsDate(goal, task.date))
        report.conflicts.push({
          source: goal.id,
          reason: 'An existing scoped goal has an out-of-period task: ' + ref,
        });
    }
  }
  for (const plan of weeklyPlans)
    for (const objective of plan.objectiveDetails ?? [])
      if (objective.goalId)
        originalGoalUses.set(objective.goalId, (originalGoalUses.get(objective.goalId) ?? 0) + 1);
  for (const plan of weeklyPlans) {
    const objectives =
      plan.objectiveDetails ??
      plan.objectives.map((title, index) => ({
        id: legacyObjectiveId(plan.weekId, index, title),
        title,
        description: '',
        deliverable: '',
        goalId: null,
        validatedAt: null,
        firstValidatedAt: null,
      }));
    const mappings = [...(plan.objectiveGoalMappings ?? [])];
    let changed = false;
    for (const task of plan.tasks)
      if (task.objectiveId && !objectives.some((objective) => objective.id === task.objectiveId))
        report.conflicts.push({
          source: plan.weekId + ':' + task.id,
          reason: 'A task points to a missing legacy objective.',
        });
    for (const objective of objectives) {
      const key = plan.weekId + ':' + objective.id;
      report.objectives++;
      report[objective.goalId ? 'linked' : 'independent']++;
      if (objective.validatedAt) report.validated++;
      if (objective.firstValidatedAt) report.historical++;
      const refs = plan.tasks
        .filter((task) => task.objectiveId === objective.id)
        .map((task) => plan.weekId + ':' + task.id);
      report.taskAssociations += refs.length;
      const mapped = mappings.find((mapping) => mapping.objectiveId === objective.id);
      if (mapped) {
        const target = goals.find((goal) => goal.id === mapped.goalId);
        if (
          !target ||
          !target.migrationSources?.some(
            (source) => source.planId === plan.id && source.objectiveId === objective.id,
          )
        )
          report.conflicts.push({
            source: key,
            reason: 'A migration mapping has no matching goal provenance.',
          });
        continue;
      }
      const original = objective.goalId
        ? goals.find((goal) => goal.id === objective.goalId)
        : undefined;
      if (objective.goalId && !original) {
        report.conflicts.push({
          source: key,
          reason: 'The objective references a missing Research Goal.',
        });
        continue;
      }
      const source: LegacyObjectiveSource = {
        planId: plan.id,
        weekId: plan.weekId,
        objectiveId: objective.id,
        title: objective.title,
        description: objective.description,
        deliverable: objective.deliverable,
        validatedAt: objective.validatedAt,
        firstValidatedAt: objective.firstValidatedAt,
        originalGoalId: objective.goalId,
        taskIds: refs,
        ...('importKey' in objective && objective.importKey
          ? { importKey: objective.importKey }
          : {}),
      };
      const reusable =
        original &&
        original.scope === GoalType.Weekly &&
        original.weekId === plan.weekId &&
        originalGoalUses.get(original.id) === 1 &&
        original.title === objective.title &&
        original.description === objective.description &&
        (original.deliverable ?? '') === objective.deliverable &&
        original.completedAt === objective.validatedAt &&
        original.firstCompletedAt === objective.firstValidatedAt &&
        original.status !== GoalStatus.Archived &&
        (original.linkedTaskIds ?? []).length === refs.length &&
        refs.every((ref) => original.linkedTaskIds?.includes(ref));
      const id = reusable
        ? original.id
        : createHash('sha256')
            .update('phd-quest:weekly-objective:v1:' + plan.id + ':' + key)
            .digest('hex')
            .slice(0, 24);
      let goal = reusable ? original : goals.find((goal) => goal.id === id);
      if (goal && !reusable) {
        report.conflicts.push({
          source: key,
          reason: 'The deterministic goal identity is occupied without a migration mapping.',
        });
        continue;
      }
      if (!goal) {
        goal = {
          legacyValidationOnly: true,
          id,
          title: objective.title,
          description: objective.description,
          deliverable: objective.deliverable,
          type: GoalType.Weekly,
          scope: GoalType.Weekly,
          weekId: plan.weekId,
          month: null,
          status: objective.validatedAt ? GoalStatus.Completed : GoalStatus.Active,
          completedAt: objective.validatedAt,
          firstCompletedAt: objective.firstValidatedAt,
          relatedWeekId: null,
          relatedRoadmapLevel: null,
          targetDate: null,
          linkedTaskIds: refs,
          createdAt: plan.createdAt,
          updatedAt: plan.updatedAt,
        };
        goals.push(goal);
        report.created++;
      } else report.reused++;
      goal.migrationSources = [...(goal.migrationSources ?? []), source];
      changedGoals.add(id);
      mappings.push({ objectiveId: objective.id, goalId: id });
      changed = true;
      report.mappings.push({
        planId: plan.id,
        weekId: plan.weekId,
        objectiveId: objective.id,
        goalId: id,
        reused: !!reusable,
      });
    }
    if (changed || plan.goalMigrationVersion !== 1) {
      plan.goalMigrationVersion = 1;
      plan.objectiveGoalMappings = mappings;
      report.changedPlans++;
    }
  }
  report.changedGoals = changedGoals.size;
  return { weeklyPlans, goals, report };
}
