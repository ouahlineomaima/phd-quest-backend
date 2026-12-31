import { SkillSourceType } from '../../../research-skills/persistence/enums/skill.enums';
import { defaultIslandStyle } from '../../../roadmap/business/services/island-style';
import { randomUUID } from 'node:crypto';
import { Types } from 'mongoose';
import { BACKUP_SECTIONS } from '../../persistence/interfaces/backup.interface';
import type {
  BackupSection,
  LegacyBackupFile,
} from '../../persistence/interfaces/backup.interface';

// Root IDs are global Mongo identities. Task/checkpoint/evidence/action local IDs
// and calendar keys inherit destination ownership and retain their historical meaning.
export function remapBackup(input: LegacyBackupFile): LegacyBackupFile {
  const file = structuredClone(input);
  const maps = Object.fromEntries(
    BACKUP_SECTIONS.map((section) => [section, new Map<string, string>()]),
  ) as Record<BackupSection, Map<string, string>>;
  const root = (section: BackupSection, id: string): string => {
    const map = maps[section];
    if (!map.has(id)) map.set(id, new Types.ObjectId().toString());
    return map.get(id)!;
  };
  const generations = new Map<string, string>();
  const years = new Map<string, string>();
  for (const state of file.data.roadmapState ?? [])
    for (const year of state.years) {
      const previous = year.id;
      year.islandStyle ??= defaultIslandStyle(previous);
      year.id = randomUUID();
      years.set(previous, year.id);
    }
  const generation = (identity: string | undefined) => {
    if (!identity) return undefined; // Approved conservative historical-link policy.
    if (!generations.has(identity)) generations.set(identity, randomUUID());
    return generations.get(identity)!;
  };
  for (const section of BACKUP_SECTIONS)
    for (const row of file.data[section] ?? []) row.id = root(section, row.id);
  for (const plan of file.data.weeklyPlans) {
    for (const mapping of plan.importedGoalMappings ?? [])
      if (mapping.goalId) mapping.goalId = root('goals', mapping.goalId);
    for (const objective of plan.objectiveDetails ?? [])
      if (objective.goalId) objective.goalId = root('goals', objective.goalId);
    for (const mapping of plan.objectiveGoalMappings ?? [])
      mapping.goalId = root('goals', mapping.goalId);
  }
  for (const goal of file.data.goals) {
    if (goal.relatedRoadmapLevelId)
      goal.relatedRoadmapLevelId = root('roadmapLevels', goal.relatedRoadmapLevelId);
    for (const source of goal.migrationSources ?? []) {
      source.planId = root('weeklyPlans', source.planId);
      if (source.originalGoalId) source.originalGoalId = root('goals', source.originalGoalId);
    }
  }
  for (const level of file.data.roadmapLevels) {
    if (level.yearId) level.yearId = years.get(level.yearId)!;
    for (const checkpoint of level.checkpoints) {
      if (checkpoint.checkpointIdentity)
        checkpoint.checkpointIdentity = generation(checkpoint.checkpointIdentity);
      if (checkpoint.goalIds)
        checkpoint.goalIds = checkpoint.goalIds.map((id) => root('goals', id));
    }
  }
  for (const receipt of file.data.xpTransactions)
    receipt.metadata.planId = root('weeklyPlans', receipt.metadata.planId);
  for (const day of file.data.dailyActivity)
    for (const event of day.events) event.planId = root('weeklyPlans', event.planId);
  for (const session of file.data.focusSessions ?? []) session.sessionId = randomUUID();
  for (const meeting of file.data.supervisorMeetings ?? []) {
    meeting.supervisorIds = meeting.supervisorIds.map((id) => root('supervisors', id));
    meeting.goalIds = meeting.goalIds.map((id) => root('goals', id));
    for (const ref of meeting.checkpointRefs) {
      if (ref.levelId) ref.levelId = root('roadmapLevels', ref.levelId);
      if (ref.checkpointIdentity) ref.checkpointIdentity = generation(ref.checkpointIdentity);
    }
  }
  for (const skill of file.data.researchSkills ?? []) {
    skill.categoryId = root('skillCategories', skill.categoryId);
    // Missing historical references get a consistently missing destination ID too.
    skill.prerequisiteIds = skill.prerequisiteIds.map((id) => root('researchSkills', id));
    for (const link of skill.associations) {
      if (link.levelId) link.levelId = root('roadmapLevels', link.levelId);
      if (link.sourceType === SkillSourceType.ResearchGoal)
        link.sourceId = root('goals', link.sourceId);
      if (link.checkpointIdentity) link.checkpointIdentity = generation(link.checkpointIdentity);
    }
  }
  for (const resource of file.data.resources ?? [])
    resource.categoryId = root('resourceCategories', resource.categoryId);
  for (const link of file.data.resourceLinks ?? []) {
    link.resourceId = root('resources', link.resourceId);
    if (link.targetType === 'goal') link.targetRef = root('goals', link.targetRef);
  }
  return file;
}
