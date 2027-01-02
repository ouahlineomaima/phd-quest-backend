import type { Types } from 'mongoose';
import type { ResourceImportDto } from '../../../resources/api/dtos/resource-import.dto';
import type { Priority, TaskStatus } from '../enums/task.enums';

export interface TaskInput {
  id: string;
  date: string;
  title: string;
  description?: string;
  estimatedMinutes: number;
  xpReward: number;
  priority: Priority;
  isOptional: boolean;
  deliverable: string;
}
export interface WeeklyPlanInput {
  schemaVersion: 1;
  weekId: string;
  startDate: string;
  endDate: string;
  title: string;
  objectives: string[];
  tasks: TaskInput[];
  notes?: string;
  resourceImport?: ResourceImportDto;
}
/** File contracts are independent of the persisted weekly-plan schema. */
export interface WeeklyImportInput extends Omit<
  WeeklyPlanInput,
  'schemaVersion' | 'objectives' | 'tasks'
> {
  schemaVersion: 1 | 2;
  objectives?: string[];
  goals?: { id: string; title: string }[];
  tasks: (TaskInput & { goalRefs?: string[] })[];
}
export interface StoredTask extends TaskInput {
  objectiveId?: string | null;
  actualMinutes: number;
  status: TaskStatus;
  completedAt: Date | null;
  firstCompletedAt?: Date | null;
}
export interface WeeklyObjective {
  id: string;
  title: string;
  description: string;
  deliverable: string;
  goalId: string | null;
  validatedAt: Date | null;
  firstValidatedAt: Date | null;
  importKey?: string;
}
export interface WeeklyPlanRecord extends Omit<WeeklyPlanInput, 'tasks' | 'resourceImport'> {
  review?: WeeklyReview;
  importedGoalMappings?: { sourceId: string; goalId: string }[];
  // Projections may be unpersisted; the storage schema requires this immutable field.
  workspaceId?: Types.ObjectId;

  goalMigrationVersion?: 1;
  objectiveGoalMappings?: { objectiveId: string; goalId: string }[];
  _id: Types.ObjectId;
  tasks: StoredTask[];
  createdAt: Date;
  updatedAt: Date;
  capacityMinutes?: number;
  phase?: string;
  theme?: string;
  objectiveDetails?: WeeklyObjective[];
  retiredTaskIds?: string[];
  editVersion?: string;
}

export const REFLECTION_FIELDS = [
  'wentWell',
  'challenges',
  'learned',
  'estimates',
  'improvements',
] as const;
export type WeeklyReflections = Record<(typeof REFLECTION_FIELDS)[number], string>;
export interface WeeklyReviewSummary {
  totalTasks: number;
  completedTasks: number;
  earnedXp: number;
  totalGoals: number;
  validatedGoals: number;
  estimatedMinutes: number;
  actualMinutes: number;
  activeDays: number;
}
export interface WeeklyReview {
  revision: number;
  status: 'draft' | 'completed';
  reflections: WeeklyReflections;
  satisfaction: number | null;
  createdAt: Date;
  updatedAt: Date;
  completedAt: Date | null;
  snapshot: WeeklyReviewSummary | null;
}
