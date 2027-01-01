import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Matches, Max, Min } from 'class-validator';

export const ACTIVITY_EVENT_TYPES = ['all', 'xp', 'task', 'focus', 'goal', 'checkpoint'] as const;
export type ActivityEventType = (typeof ACTIVITY_EVENT_TYPES)[number];
export type RecordedEventType = Exclude<ActivityEventType, 'all'>;

export class ActivityYearQuery {
  @IsString()
  @Matches(/^[0-9]{4}$/)
  year!: string;
}
export class ActivityRangeQuery {
  @IsString()
  @Matches(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/)
  from!: string;
  @IsString()
  @Matches(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/)
  to!: string;
}
export class StreakHistoryQuery {
  @IsOptional() @IsIn(['daily', 'weekly']) mode?: 'daily' | 'weekly';
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100000) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(20) pageSize = 5;
}
export class ActivityEventsQuery {
  @IsOptional()
  @IsIn(ACTIVITY_EVENT_TYPES)
  type: ActivityEventType = 'all';
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100000)
  page = 1;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  pageSize = 5;
}
export interface ActivityMetrics {
  xpEarned: number;
  tasksCompleted: number;
  focusSeconds: number;
  goalValidations: number;
  checkpointValidations: number;
}
export interface WeeklyStreakPeriod {
  from: string;
  to: string;
  status: 'qualified' | 'protected' | 'unsuccessful' | 'ongoing';
  activeDays: number;
  requiredDays: number;
}
export interface ActivityDay {
  weeklyStreak?: WeeklyStreakPeriod;
  streakRestDay?: boolean;
  streakProtectedWeek?: boolean;
  date: string;
  period: 'elapsed' | 'future' | 'before-history' | 'no-history';
  eligibleForConsistency: boolean;
  streakEligible: boolean | null;
  streakProtected?: boolean;
  metrics: ActivityMetrics | null;
}
export interface ActivityEventDto {
  id: string;
  type: RecordedEventType;
  occurredAt: string;
  label: string;
  xpEarned: number;
  tasksCompleted: number;
  focusSeconds: number;
}
