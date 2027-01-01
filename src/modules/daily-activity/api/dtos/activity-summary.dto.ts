export interface ActivitySummaryDto {
  streakMode?: 'daily' | 'weekly';
  streakUnit?: 'days' | 'weeks';
  remainingRestDays?: number | null;
  currentWeek?: { from: string; to: string; activeDays: number; requiredDays: number };
  freezeBalance?: number;
  longestActiveStreak?: number;
  freezeReconciliationPending?: boolean;
  currentStreak: number;
  longestStreak: number;
  todayActivity: {
    date: string;
    taskCompletionCount: number;
    firstActivityAt: string | null;
    lastActivityAt: string | null;
  };
}
