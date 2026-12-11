import type { TaskStatus } from '../../../weekly-plans/persistence/enums/task.enums';
import type { GoalStatus, GoalType } from '../enums/goal.enums';
import type { Types } from 'mongoose';
export interface GoalRecord {
  // Projections may be unpersisted; the storage schema requires this immutable field.
  workspaceId?: Types.ObjectId;

  /** Missing explicit scope on legacy goals means unrestricted Research scope. */
  scope?: GoalType;
  weekId?: string | null;
  month?: string | null;
  deliverable?: string;
  migrationSources?: LegacyObjectiveSource[];
  legacyValidationOnly?: boolean;
  firstNativeCompletedAt?: Date | null;
  linkedTaskIds?: string[];
  _id: Types.ObjectId;
  title: string;
  description: string;
  type: GoalType;
  status: GoalStatus;
  targetDate: string | null;
  relatedWeekId: string | null;
  relatedRoadmapLevelId?: string | null;
  relatedRoadmapLevel: number | null;
  completedAt: Date | null;
  firstCompletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface LegacyObjectiveSource {
  planId: string;
  weekId: string;
  objectiveId: string;
  title: string;
  description: string;
  deliverable: string;
  validatedAt: string | null;
  firstValidatedAt: string | null;
  originalGoalId: string | null;
  taskIds: string[];
  importKey?: string;
}
export interface LinkedTaskState {
  sourceId: string;
  weekId: string;
  taskId: string;
  title: string;
  date: string;
  status: TaskStatus;
}
export interface GoalProgress {
  mode: 'linked' | 'manual';
  completed: number;
  total: number;
  percentage: number | null;
}
