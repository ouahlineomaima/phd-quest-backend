import type { Types } from 'mongoose';
export interface ActivityEvent {
  eventId: string;
  sourceId: string;
  planId: string;
  taskId: string;
  occurredAt: Date;
}
export interface DailyActivityRecord {
  workspaceId?: Types.ObjectId;
  userId?: Types.ObjectId;
  date: string;
  taskCompletionCount: number;
  firstActivityAt: Date;
  lastActivityAt: Date;
  events: ActivityEvent[];
}
