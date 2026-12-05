import type { Types } from 'mongoose';
export interface RoadmapYear {
  id: string;
  title: string;
  order: number;
}
export interface RoadmapState {
  workspaceId?: Types.ObjectId;
  modelVersion: 2;
  years: RoadmapYear[];
  /** Immutable legacy aliases are allocated monotonically, never recycled on deletion. */
  nextLevelNumber: number;
}
