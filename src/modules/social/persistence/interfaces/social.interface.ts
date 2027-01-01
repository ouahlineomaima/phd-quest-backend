import type {
  SocialMetric,
  FriendshipStatus,
  CompetitionState,
  MemberStatus,
  NotificationType,
} from '../enums/social.enums';
export interface SocialProfile {
  _id: string;
  friendCode: string;
  fence: number;
  createdAt: Date;
}
export interface Friendship {
  _id: string;
  users: string[];
  requester: string;
  recipient: string;
  status: FriendshipStatus;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  cooldownUntil: Date | null;
  acceptedAt: Date | null;
}
export interface Competition {
  mode?: 'classic' | 'high-stakes';
  rewardPolicy?: {
    version: 'competition-rewards-v1' | 'competition-rewards-v2';
    allocations: number[];
    minimum: number;
    lastPlacePenalty: boolean;
  };
  rewardSettlement?: {
    phase: 'scores' | 'payouts' | 'complete';
    cursor: string;
    cutoff: Date;
    inclusive: boolean;
    valid?: boolean;
    registered?: number;
    qualified?: number;
    min?: number;
    max?: number;
    lastCount?: number;
    voidReason?: string;
  };
  startedCursor?: string;
  startedNotificationsDone?: boolean;
  winnerCount?: number;
  _id: string;
  creator: string;
  title: string;
  description: string;
  type: 'race' | 'challenge';
  metric: SocialMetric;
  target: number | null;
  startDate: string;
  endDate: string;
  timezone: string;
  startsAt: Date;
  endsAt: Date;
  state: CompetitionState;
  version: number;
  fence: number;
  createdAt: Date;
  updatedAt: Date;
  completedAt: Date | null;
  reason: string | null;
  winners: string[];
  lastEvidenceAt?: Date;
  reconcileAfter?: Date;
}
export interface CompetitionMember {
  highStakesConsentAt?: Date;
  stakesRetained?: boolean;
  rewardRegistered?: boolean;
  rewardQualified?: boolean;
  rewardResult?: {
    freezesEarned: number;
    freezesForfeited: number;
    xpDeducted: number;
    pendingXp: number;
    policyVersion: string;
    at: Date;
  };
  _id: string;
  competitionId: string;
  userId: string;
  workspaceId: string;
  status: MemberStatus;
  version: number;
  invitedAt: Date;
  acceptedAt: Date | null;
  withdrawnAt: Date | null;
  reason?: string;
  score: number;
  targetAchievedAt: Date | null;
  streakDays?: { date: string; at: Date }[];
  final?: { score: number; rank: number | null; winner: boolean; eligible: boolean };
}
export interface SocialNotification {
  originTab?: string;
  originSession?: string;
  positive?: boolean;
  workspaceId?: string;
  category?: 'social' | 'readiness' | 'milestones' | 'reminders';
  route?: string;
  sourceKey?: string;
  expiresAt?: Date;
  presentedAt?: Date;
  obsoleteAt?: Date;
  reminderKind?:
    'tasks' | 'streak' | 'goals' | 'weekly' | 'meetings' | 'competitions' | 'levels' | 'defense';
  inAppVisible?: boolean;
  _id: string;
  recipient: string;
  actor: string;
  type: NotificationType;
  reference: string;
  version: number;
  title: string;
  createdAt: Date;
  readAt: Date | null;
  description?: string;
  victory?: {
    freezesEarned?: number;
    rank?: number;
    winner?: boolean;
    competitionName: string;
    metric: SocialMetric;
    target: number;
    shared: boolean;
    achievedAt: Date;
  };
  celebratedAt?: Date;
}
export interface NotificationJob {
  reminderKind?: SocialNotification['reminderKind'];
  workspaceId?: string;
  channel?: 'email' | 'push';
  pushDelivered?: string[];
  _id: string;
  notificationId: string;
  state: 'pending' | 'processing' | 'delivered' | 'failed' | 'obsolete';
  attempts: number;
  nextAttemptAt: Date;
  leaseUntil: Date | null;
  leaseToken: string | null;
  createdAt: Date;
  deliveredAt: Date | null;
  firstAttemptAt?: Date;
  providerId?: string;
  diagnostic?: string;
}
export interface SocialEvidence {
  _id: string;
  competitionId: string;
  userId: string;
  workspaceId: string;
  source: string;
  kind: 'event' | 'interval';
  metric: SocialMetric;
  at: Date;
  value: number;
  from?: Date;
  to?: Date;
  sessionId?: string;
}
