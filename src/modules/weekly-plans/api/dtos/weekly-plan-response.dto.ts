import type {
  WeeklyPlanInput,
  WeeklyImportInput,
  TaskInput,
} from '../../persistence/interfaces/weekly-plan.interface';
import type { TaskStatus } from '../../persistence/enums/task.enums';
import type { ResourceImportService } from '../../../resources/business/services/resource-import.service';
import type { WeeklyObjective } from '../../persistence/interfaces/weekly-plan.interface';

export interface SavedTaskDto extends TaskInput {
  hasFocusHistory?: boolean;
  objectiveId?: string | null;
  status: TaskStatus;
  actualMinutes: number;
  completedAt: string | null;
  firstCompletedAt: string | null;
}
export interface WeeklyPlanResponseDto extends Omit<WeeklyPlanInput, 'tasks'> {
  reviewStatus: 'not-started' | 'draft' | 'completed';
  reviewEligible?: boolean;
  editVersion: string;
  capacityMinutes: number;
  phase: string;
  theme: string;
  objectiveDetails: (Omit<WeeklyObjective, 'validatedAt' | 'firstValidatedAt'> & {
    validatedAt: string | null;
    firstValidatedAt: string | null;
  })[];
  workload: {
    capacityMinutes: number;
    plannedMinutes: number;
    remainingMinutes: number;
    actualMinutes: number;
    overallocated: boolean;
    legacyCapacity: boolean;
  };
  id: string;
  tasks: SavedTaskDto[];
  createdAt: string;
  updatedAt: string;
}
export interface WeekSummaryDto {
  id: string;
  weekId: string;
  startDate: string;
  endDate: string;
  title: string;
  taskCount: number;
  estimatedMinutes: number;
  potentialXp: number;
  createdAt: string;
  updatedAt: string;
}
export interface WorkloadDto {
  taskCount: number;
  estimatedMinutes: number;
  potentialXp: number;
}
export interface ImportPreviewDto {
  resourceImport?: ReturnType<ResourceImportService['response']> | null;
  plan: WeeklyImportInput;
  totals: WorkloadDto;
  days: (WorkloadDto & { date: string })[];
  canImport: boolean;
  conflicts: { code: string; field: string; message: string }[];
}
