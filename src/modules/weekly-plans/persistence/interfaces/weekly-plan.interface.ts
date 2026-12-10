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
