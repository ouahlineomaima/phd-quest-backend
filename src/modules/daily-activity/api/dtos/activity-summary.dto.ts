export interface ActivitySummaryDto {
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
