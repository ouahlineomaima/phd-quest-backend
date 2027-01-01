import type { ActivityEventDto, RecordedEventType } from '../../api/dtos/activity.dto';
export interface ActivityEventRecord extends Omit<ActivityEventDto, 'occurredAt'> {
  occurredAt: Date;
}
export interface ActivityBuckets {
  type: RecordedEventType;
  firstAt: Date | null;
  days: { _id: Date; value: number }[];
}
export interface ActivityStreakRecord {
  mode?: 'daily' | 'weekly';
  unit?: 'days' | 'weeks';
  firstDate: string | null;
  currentStreak: number;
  longestStreak: number;
  dates: string[];
}
