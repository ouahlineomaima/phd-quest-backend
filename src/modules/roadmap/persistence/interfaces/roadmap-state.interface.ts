import type { Types } from 'mongoose';
import type { IslandStyle } from '../../business/services/island-style';
export interface RoadmapYear {
  islandStyle?: IslandStyle;
  id: string;
  title: string;
  order: number;
}
export interface RoadmapState {
  defenseTargetDate?: string | null;
  defenseTargetChangedAt?: string;
  workspaceId?: Types.ObjectId;
  modelVersion: 2;
  years: RoadmapYear[];
  /** Immutable legacy aliases are allocated monotonically, never recycled on deletion. */
  nextLevelNumber: number;
}
