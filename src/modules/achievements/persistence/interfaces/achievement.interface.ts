import type { Types } from 'mongoose';
export interface AchievementRecord {
  workspaceId?: Types.ObjectId;
  userId?: Types.ObjectId;
  code: string;
  title: string;
  description: string;
  icon: string;
  category: string;
  unlockedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}
