import type { Types } from 'mongoose';
import type { RoadmapStatus } from '../enums/roadmap.enums';
export interface Checkpoint {
  checkpointIdentity?: string;
  goalIds?: string[];
  id: string;
  title: string;
  description?: string;
  mandatory: boolean;
  completed: boolean;
  validatedAt: Date | null;
  firstValidatedAt: Date | null;
  evidence: string;
}
export interface RoadmapLevel {
  targetDate?: string | null;
  targetDateChangedAt?: Date;
  id?: string;
  phase?: 'preparation' | 'research';
  yearId?: string | null;
  order?: number;
  displayNumber?: number;
  yearNumber?: number | null;
  // Projections may be unpersisted; the storage schema requires this immutable field.
  workspaceId?: Types.ObjectId;

  yearTitle?: string;
  levelNumber: number;
  year: number | null;
  title: string;
  description: string;
  objectives: string[];
  checkpoints: Checkpoint[];
  status: RoadmapStatus;
  completedAt: Date | null;
  needsRevalidation?: boolean;
  validationUpdatedAt?: Date;
  firstCheckpointValidatedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}
