import type {
  WeeklyPlanRecord,
  StoredTask,
} from '../../../weekly-plans/persistence/interfaces/weekly-plan.interface';
import type {
  ResourceCategory,
  ResourceRecord,
  ResourceLink,
} from '../../../resources/persistence/interfaces/resource.interface';
import type { XpTransaction } from '../../../gamification/persistence/interfaces/xp-transaction.interface';
import type {
  DailyActivityRecord,
  ActivityEvent,
} from '../../../daily-activity/persistence/interfaces/daily-activity.interface';
import type { RoadmapLevel } from '../../../roadmap/persistence/interfaces/roadmap.interface';
import type { RoadmapState } from '../../../roadmap/persistence/interfaces/roadmap-state.interface';
import type { GoalRecord } from '../../../goals/persistence/interfaces/goal.interface';
import type { AchievementRecord } from '../../../achievements/persistence/interfaces/achievement.interface';
import type { FocusSession } from '../../../focus-sessions/persistence/interfaces/focus-session.interface';
import type {
  SupervisorRecord,
  MeetingRecord,
} from '../../../supervisor-meetings/persistence/interfaces/meeting.interface';
import type {
  CategoryRecord,
  SkillRecord,
  StateRecord,
} from '../../../research-skills/persistence/interfaces/skill.interface';
import type { PersonalChallenge } from '../../../challenges/persistence/interfaces/challenge.interface';
export type Serialized<T> = T extends Date
  ? string
  : T extends readonly (infer Item)[]
    ? Serialized<Item>[]
    : T extends object
      ? { [K in keyof T]: Serialized<T[K]> }
      : T;
export type BackupRecord<T> = Serialized<
  Omit<T, '_id' | 'editVersion' | 'userId' | 'workspaceId'>
> & { id: string };
export interface BackupRecords {
  challenges: BackupRecord<PersonalChallenge>;
  resourceCategories: BackupRecord<ResourceCategory>;
  resources: BackupRecord<ResourceRecord>;
  resourceLinks: BackupRecord<ResourceLink>;
  weeklyPlans: BackupRecord<WeeklyPlanRecord>;
  xpTransactions: BackupRecord<XpTransaction>;
  dailyActivity: BackupRecord<DailyActivityRecord>;
  roadmapLevels: BackupRecord<RoadmapLevel>;
  roadmapState: BackupRecord<RoadmapState>;
  goals: BackupRecord<GoalRecord>;
  achievements: BackupRecord<AchievementRecord>;
  focusSessions: BackupRecord<FocusSession>;
  supervisors: BackupRecord<SupervisorRecord>;
  supervisorMeetings: BackupRecord<MeetingRecord>;
  skillCategories: BackupRecord<CategoryRecord>;
  researchSkills: BackupRecord<SkillRecord>;
  skillTreeState: BackupRecord<StateRecord>;
}
export type BackupData = { [K in keyof BackupRecords]: BackupRecords[K][] };
export type BackupTask = Serialized<StoredTask>;
export type BackupEvent = Serialized<ActivityEvent>;
export const BACKUP_SECTIONS = [
  'challenges',
  'resourceCategories',
  'resources',
  'resourceLinks',
  'weeklyPlans',
  'xpTransactions',
  'dailyActivity',
  'roadmapLevels',
  'roadmapState',
  'goals',
  'achievements',
  'focusSessions',
  'supervisors',
  'supervisorMeetings',
  'skillCategories',
  'researchSkills',
  'skillTreeState',
] as const;
export type BackupSection = (typeof BACKUP_SECTIONS)[number];
export const OPTIONAL_BACKUP_SECTIONS = [
  'challenges',
  'resourceCategories',
  'resources',
  'resourceLinks',
  'roadmapState',
  'focusSessions',
  'supervisors',
  'supervisorMeetings',
  'skillCategories',
  'researchSkills',
  'skillTreeState',
] as const;
export type OptionalBackupSection = (typeof OPTIONAL_BACKUP_SECTIONS)[number];
export type LegacyBackupData = Omit<BackupData, OptionalBackupSection> &
  Partial<Pick<BackupData, OptionalBackupSection>>;
export interface LegacyBackupFile {
  application: 'phd-quest';
  schemaVersion: 1 | 2;
  exportedAt: string;
  settings: { timezone: string; weeklyBaselineMinutes: 360 };
  counts: Record<Exclude<BackupSection, OptionalBackupSection>, number> &
    Partial<Record<OptionalBackupSection, number>>;
  data: LegacyBackupData;
}
export interface BackupFile extends LegacyBackupFile {
  counts: Record<BackupSection, number>;
  data: BackupData;
}
export const MAX_BACKUP_BYTES = 20 * 1024 * 1024;
export const RESTORE_CONFIRMATION = 'REPLACE ALL DATA';
