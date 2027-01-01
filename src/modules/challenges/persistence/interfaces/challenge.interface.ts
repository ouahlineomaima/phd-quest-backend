export const CHALLENGE_METRICS = [
  'tasks',
  'focus',
  'xp',
  'days',
  'goals',
  'checkpoints',
  'manual',
] as const;
export type ChallengeMetric = (typeof CHALLENGE_METRICS)[number];
export type ChallengeStatus = 'upcoming' | 'active' | 'completed' | 'expired' | 'cancelled';
export interface RewardLedgerRecord {
  workspaceId: string;
  userId: string;
  challengeId: string;
  sourceId: string;
  kind: 'reward-grant' | 'freeze-consumption' | 'freeze-forfeiture' | 'xp-deduction' | 'penalty';
  rewardType?: 'streak_freeze' | 'xp';
  amount: number;
  at: Date;
  date?: string;
  title?: string;
  remaining?: number;
  remainingXp?: number;
  paidXp?: number;
  paidFreeze?: number;
}
export interface PersonalChallenge {
  _id: string;
  workspaceId: string;
  userId: string;
  requestId: string;
  editVersion: string;
  title: string;
  description: string;
  personalReward: string;
  metric: ChallengeMetric;
  manualMode?: 'simple' | 'measurable';
  manualUnit?: string;
  target: number;
  startDate: string;
  deadline: string;
  timezone: string;
  startAt: Date;
  endAt: Date;
  createdAt: Date;
  updatedAt: Date;
  status: ChallengeStatus;
  progress: number;
  policyVersion: string;
  tier: 'personal' | 'bronze' | 'silver' | 'gold';
  prospectiveFreezes: number;
  restored: boolean;
  trackingComplete?: boolean;
  completedAt: Date | null;
  cancelledAt: Date | null;
  evidenceCount: number;
  evidenceDigest: string;
  completionEvidence: {
    policyVersion: string;
    target: number;
    progress: number;
    evidenceCount: number;
    evidenceDigest: string;
    prospectiveFreezes: number;
    distribution: 'deferred' | 'issued';
  } | null;
}
