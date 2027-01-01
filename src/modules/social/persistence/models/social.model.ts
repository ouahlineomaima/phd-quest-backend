import type { mongo } from 'mongoose';
export const SOCIAL_COLLECTIONS = [
  'social_profiles',
  'friendships',
  'competitions',
  'competition_members',
  'notifications',
  'notification_outbox',
  'social_activity_evidence',
] as const;
export const SOCIAL_INDEXES: {
  collection: (typeof SOCIAL_COLLECTIONS)[number];
  key: mongo.IndexSpecification;
  options: mongo.CreateIndexesOptions;
}[] = [
  {
    collection: 'competition_members',
    key: { competitionId: 1, _id: 1 },
    options: { name: 'competition_member_batches' },
  },
  {
    collection: 'competition_members',
    key: { competitionId: 1, 'final.eligible': 1, 'final.score': -1 },
    options: { name: 'competition_final_ranks' },
  },
  {
    collection: 'competitions',
    key: { 'rewardSettlement.phase': 1, reconcileAfter: 1, startsAt: 1 },
    options: { name: 'competition_financial_due' },
  },
  {
    collection: 'social_profiles',
    key: { friendCode: 1 },
    options: { unique: true, name: 'social_code_unique' },
  },
  {
    collection: 'friendships',
    key: { users: 1, status: 1, updatedAt: -1, _id: -1 },
    options: { name: 'friends_owner_status_page' },
  },
  {
    collection: 'competition_members',
    key: { competitionId: 1, userId: 1 },
    options: { unique: true, name: 'competition_user_unique' },
  },
  {
    collection: 'competition_members',
    key: { userId: 1, status: 1, invitedAt: -1, _id: -1 },
    options: { name: 'competition_member_lists' },
  },
  {
    collection: 'competitions',
    key: { state: 1, startsAt: 1, endsAt: 1 },
    options: { name: 'competition_due' },
  },
  {
    collection: 'competitions',
    key: { state: 1, reconcileAfter: 1 },
    options: { name: 'competition_reconcile_queue' },
  },
  {
    collection: 'notifications',
    key: { recipient: 1, createdAt: -1, _id: -1 },
    options: { name: 'notifications_recipient_page' },
  },
  {
    collection: 'notifications',
    key: { recipient: 1, readAt: 1 },
    options: { name: 'notifications_unread' },
  },
  {
    collection: 'notification_outbox',
    key: { state: 1, nextAttemptAt: 1, leaseUntil: 1 },
    options: { name: 'notification_delivery_due' },
  },
  {
    collection: 'social_activity_evidence',
    key: { competitionId: 1, userId: 1, sessionId: 1, kind: 1 },
    options: { name: 'competition_evidence_lookup' },
  },
  {
    collection: 'social_activity_evidence',
    key: { userId: 1, workspaceId: 1, sessionId: 1, kind: 1, source: 1 },
    options: { name: 'focus_discard_evidence' },
  },
];
