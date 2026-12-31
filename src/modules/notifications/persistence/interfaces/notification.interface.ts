import type { Types } from 'mongoose';
export const NOTICE_CATEGORIES = ['social', 'readiness', 'milestones', 'reminders'] as const;
export const NOTICE_CHANNELS = ['inApp', 'desktop', 'email', 'push'] as const;
export const REMINDER_KINDS = [
  'tasks',
  'streak',
  'goals',
  'weekly',
  'meetings',
  'competitions',
  'levels',
  'defense',
] as const;
export type NoticeCategory = (typeof NOTICE_CATEGORIES)[number];
export type NoticeChannel = (typeof NOTICE_CHANNELS)[number];
export type ReminderKind = (typeof REMINDER_KINDS)[number];
export interface ReminderRule {
  time: string;
  leadMinutes: number[];
  channels: Record<NoticeChannel, boolean>;
}
export interface ReminderSettings {
  enabled: boolean;
  timezone: string;
  quietEnabled: boolean;
  quietStart: string;
  quietEnd: string;
  rules: Record<ReminderKind, ReminderRule>;
}
export interface NotificationTransition {
  _id: string;
  userId?: string;
  workspaceId?: string;
  kind?: 'transition';
  version?: number;
  ready?: boolean;
  after?: Types.ObjectId | string | null;
  until?: Date;
}
export interface ReminderSource extends Record<string, unknown> {
  _id: Types.ObjectId | string;
}
export interface NoticePreferences {
  mapAppearance?: 'fantasy-game' | 'anime-adventure' | 'normal';
  mapAppearanceVersion?: number;
  reminderSound?: {
    enabled: boolean;
    style: 'soft-bell' | 'digital-pulse' | 'warm-chime' | 'attention';
    volume: number;
  };
  celebrations?: {
    soundEnabled: boolean;
    style: 'achievement' | 'chime' | 'level-up' | 'triumph';
    volume: number;
    confettiEnabled: boolean;
  };
  desktopDetails?: boolean;
  notificationQuiet?: { enabled: boolean; start: string; end: string };
  _id: string;
  userId: string;
  workspaceId: string;
  version: number;
  categories: Record<NoticeCategory, Record<NoticeChannel, boolean>>;
  reminders: Record<ReminderKind, boolean>;
  leadMinutes: number;
  dailyHour: number;
  quietStart: number;
  quietEnd: number;
  reminderSettings?: ReminderSettings;
  reminderChangedAt?: Partial<Record<ReminderKind, Date>>;
}
export interface ResearchNotice {
  originTab?: string;
  originSession?: string;
  positive?: boolean;
  _id: string;
  recipient: string;
  workspaceId: string;
  actor: string;
  type: 'research-ready' | 'research-milestone' | 'research-reminder';
  category: Exclude<NoticeCategory, 'social'>;
  reference: string;
  version: number;
  title: string;
  description: string;
  route: string;
  sourceKey: string;
  createdAt: Date;
  readAt: Date | null;
  presentedAt?: Date;
  obsoleteAt?: Date;
  expiresAt?: Date;
  reminderKind?: ReminderKind;
  inAppVisible?: boolean;
}
export interface ReminderJob {
  _id: string;
  userId: string;
  workspaceId: string;
  kind: ReminderKind;
  sourceId: string;
  sourceVersion: string;
  title: string;
  route: string;
  dueAt: Date;
  expiresAt: Date;
  state: 'pending' | 'processing' | 'delivered' | 'obsolete';
  leaseUntil: Date | null;
  leaseToken: string | null;
  scheduleVersion?: string;
  leadMinutes?: number;
}
export interface PushRecord {
  sessionId: string;
  _id: string;
  userId: string;
  workspaceId: string;
  deviceId: string;
  endpoint: string;
  keys: { p256dh: string; auth: string };
  createdAt: Date;
  updatedAt: Date;
}
