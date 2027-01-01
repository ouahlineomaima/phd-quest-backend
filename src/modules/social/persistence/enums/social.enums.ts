export const METRICS = ['xp', 'tasks', 'focus', 'streak', 'goals'] as const;
export type SocialMetric = (typeof METRICS)[number];
export type FriendshipStatus = 'pending' | 'accepted' | 'declined' | 'cancelled' | 'removed';
export type CompetitionState = 'scheduled' | 'active' | 'completed' | 'cancelled';
export type MemberStatus = 'invited' | 'accepted' | 'declined' | 'withdrawn';
export type NotificationType =
  | 'competition-penalty'
  | 'streak-protected'
  | 'research-ready'
  | 'research-milestone'
  | 'research-reminder'
  | 'friend-request'
  | 'friend-accepted'
  | 'friend-declined'
  | 'friend-cancelled'
  | 'competition-invitation'
  | 'competition-started'
  | 'competition-completed';
