import { Schema } from 'mongoose';
export const CHALLENGE_MODEL = 'PersonalChallenge';
export const CHALLENGE_COLLECTIONS = ['personal_challenges', 'personal_challenge_credits'] as const;
export const challengeSchema = new Schema(
  {
    _id: { type: String, required: true },
    workspaceId: { type: String, required: true },
    userId: { type: String, required: true },
    requestId: { type: String, required: true },
    editVersion: { type: String, required: true },
    title: { type: String, required: true },
    description: String,
    personalReward: String,
    metric: {
      type: String,
      enum: ['tasks', 'focus', 'xp', 'days', 'goals', 'checkpoints', 'manual'],
      required: true,
    },
    target: Number,
    manualMode: { type: String, enum: ['simple', 'measurable'] },
    manualUnit: String,
    startDate: String,
    deadline: String,
    timezone: String,
    startAt: Date,
    endAt: Date,
    createdAt: Date,
    updatedAt: Date,
    status: { type: String, enum: ['upcoming', 'active', 'completed', 'expired', 'cancelled'] },
    progress: Number,
    policyVersion: String,
    tier: { type: String, enum: ['personal', 'bronze', 'silver', 'gold'] },
    prospectiveFreezes: Number,
    restored: Boolean,
    trackingComplete: Boolean,
    completedAt: Date,
    cancelledAt: Date,
    evidenceCount: Number,
    evidenceDigest: String,
    completionEvidence: { type: Object, default: null },
  },
  { collection: 'personal_challenges', strict: 'throw', versionKey: false },
);
export const CHALLENGE_INDEXES = [
  {
    collection: 'personal_challenge_credits',
    key: { workspaceId: 1, userId: 1, kind: 1, remainingXp: 1, at: 1, _id: 1 },
    options: { name: 'reward_pending_penalties' },
  },
  {
    collection: 'personal_challenges',
    key: {
      workspaceId: 1,
      userId: 1,
      'completionEvidence.distribution': 1,
      completedAt: 1,
      _id: 1,
    },
    options: { name: 'challenge_reward_pending' },
  },
  {
    collection: 'personal_challenge_credits',
    key: { workspaceId: 1, userId: 1, at: 1, _id: 1 },
    options: {
      name: 'reward_available',
      partialFilterExpression: { kind: 'reward-grant', remaining: { $gt: 0 } },
    },
  },
  {
    collection: 'personal_challenge_credits',
    key: { workspaceId: 1, userId: 1, kind: 1, at: -1, _id: -1 },
    options: { name: 'reward_history' },
  },
  {
    collection: 'personal_challenge_credits',
    key: { workspaceId: 1, userId: 1, kind: 1, date: 1 },
    options: { name: 'reward_protected_dates' },
  },
  {
    collection: 'personal_challenge_credits',
    key: { workspaceId: 1, userId: 1, metric: 1, startAt: 1, endAt: 1 },
    options: { name: 'challenge_reward_period', partialFilterExpression: { kind: 'reservation' } },
  },
  {
    collection: 'weekly_plans',
    key: { workspaceId: 1, 'tasks.firstCompletedAt': 1 },
    options: { name: 'challenge_task_first_date' },
  },
  {
    collection: 'goals',
    key: { workspaceId: 1, firstCompletedAt: 1 },
    options: { name: 'challenge_goal_first_date' },
  },
  {
    collection: 'xp_transactions',
    key: { userId: 1, workspaceId: 1, awardedAt: 1 },
    options: { name: 'challenge_xp_date' },
  },
  {
    collection: 'personal_challenges',
    key: { workspaceId: 1, userId: 1, requestId: 1 },
    options: { unique: true, name: 'challenge_request_unique' },
  },
  {
    collection: 'personal_challenges',
    key: { workspaceId: 1, userId: 1, status: 1, endAt: 1 },
    options: { name: 'challenge_scope_status' },
  },
  {
    collection: 'personal_challenge_credits',
    key: { workspaceId: 1, userId: 1, kind: 1, endedAt: -1, _id: -1 },
    options: { name: 'streak_segment_history' },
  },
  {
    collection: 'personal_challenge_credits',
    key: { workspaceId: 1, userId: 1, challengeId: 1, sourceId: 1 },
    options: { unique: true, name: 'challenge_credit_unique' },
  },
] as const;
