export type StreakMode = 'daily' | 'weekly';
export interface StreakPolicy {
  mode: StreakMode;
  restDays: number;
  effectiveFrom: string;
  id: string;
}
export interface ResearchPreferences {
  workspaceId: string;
  userId: string;
  challengeId: 'preferences';
  sourceId: 'research';
  kind: 'research-preferences';
  revision: number;
  weeklyCapacityMinutes: number;
  pending?: StreakPolicy;
}
export interface PersonalStreakState {
  workspaceId: string;
  userId: string;
  challengeId: 'streak';
  sourceId: 'state';
  kind: 'streak-state';
  cursor: string;
  legacyThrough: string;
  weeklyMilestonesInitialized?: boolean;
  policy: StreakPolicy;
  segmentId: string;
  current: number;
  longest: number;
  historicalDailyLongest: number;
  restWeek: string;
  restUsed: number;
}
