import type { mongo } from 'mongoose';
export const NOTICE_COLLECTIONS = [
  'notification_preferences',
  'notification_reminders',
  'notification_push_subscriptions',
  'notification_transitions',
] as const;
const text = { bsonType: 'string' },
  date = { bsonType: 'date' },
  nullableDate = { bsonType: ['date', 'null'] };
export function noticeValidator(collection: string) {
  if (collection === 'notification_preferences')
    return {
      $jsonSchema: {
        bsonType: 'object',
        required: [
          '_id',
          'userId',
          'workspaceId',
          'version',
          'categories',
          'reminders',
          'leadMinutes',
          'dailyHour',
          'quietStart',
          'quietEnd',
        ],
        additionalProperties: false,
        properties: {
          _id: text,
          userId: text,
          workspaceId: text,
          version: { bsonType: ['int', 'long', 'double'], minimum: 0 },
          mapAppearance: { enum: ['fantasy-game', 'anime-adventure', 'normal'] },
          mapAppearanceVersion: { bsonType: ['int', 'long', 'double'], minimum: 0, multipleOf: 1 },
          categories: {
            bsonType: 'object',
            required: ['social', 'readiness', 'milestones', 'reminders'],
          },
          reminders: {
            bsonType: 'object',
            required: ['tasks', 'streak', 'goals', 'weekly', 'meetings', 'competitions'],
          },
          leadMinutes: { enum: [15, 30, 60, 120, 1440] },
          dailyHour: { bsonType: ['int', 'double'], minimum: 0, maximum: 23 },
          quietStart: { bsonType: ['int', 'double'], minimum: 0, maximum: 23 },
          quietEnd: { bsonType: ['int', 'double'], minimum: 0, maximum: 23 },
          reminderSettings: {
            bsonType: 'object',
            required: ['enabled', 'timezone', 'quietEnabled', 'quietStart', 'quietEnd', 'rules'],
          },
          reminderChangedAt: { bsonType: 'object' },
          celebrations: {
            bsonType: 'object',
            required: ['soundEnabled', 'style', 'volume', 'confettiEnabled'],
            additionalProperties: false,
            properties: {
              soundEnabled: { bsonType: 'bool' },
              style: { enum: ['achievement', 'chime', 'level-up', 'triumph'] },
              volume: { bsonType: ['int', 'double'], minimum: 0, maximum: 100 },
              confettiEnabled: { bsonType: 'bool' },
            },
          },
          reminderSound: {
            bsonType: 'object',
            required: ['enabled', 'style', 'volume'],
            additionalProperties: false,
            properties: {
              enabled: { bsonType: 'bool' },
              style: { enum: ['soft-bell', 'digital-pulse', 'warm-chime', 'attention'] },
              volume: { bsonType: ['int', 'double'], minimum: 0, maximum: 100 },
            },
          },
          desktopDetails: { bsonType: 'bool' },
          notificationQuiet: {
            bsonType: 'object',
            required: ['enabled', 'start', 'end'],
            additionalProperties: false,
            properties: { enabled: { bsonType: 'bool' }, start: text, end: text },
          },
        },
      },
    };
  if (collection === 'notification_reminders')
    return {
      $jsonSchema: {
        bsonType: 'object',
        required: [
          '_id',
          'userId',
          'workspaceId',
          'kind',
          'sourceId',
          'sourceVersion',
          'title',
          'route',
          'dueAt',
          'expiresAt',
          'state',
          'leaseUntil',
          'leaseToken',
        ],
        additionalProperties: false,
        properties: {
          _id: text,
          userId: text,
          workspaceId: text,
          kind: {
            enum: [
              'tasks',
              'streak',
              'goals',
              'weekly',
              'meetings',
              'competitions',
              'levels',
              'defense',
            ],
          },
          sourceId: text,
          sourceVersion: text,
          title: text,
          route: text,
          dueAt: date,
          expiresAt: date,
          state: { enum: ['pending', 'processing', 'delivered', 'obsolete'] },
          leaseUntil: nullableDate,
          leaseToken: { bsonType: ['string', 'null'] },
          scheduleVersion: text,
          leadMinutes: { bsonType: ['int', 'double'], minimum: 1, maximum: 43200 },
        },
      },
    };
  if (collection === 'notification_push_subscriptions')
    return {
      $jsonSchema: {
        bsonType: 'object',
        required: [
          '_id',
          'userId',
          'workspaceId',
          'sessionId',
          'deviceId',
          'endpoint',
          'keys',
          'createdAt',
          'updatedAt',
        ],
        additionalProperties: false,
        properties: {
          _id: text,
          userId: text,
          workspaceId: text,
          sessionId: text,
          deviceId: text,
          endpoint: text,
          keys: {
            bsonType: 'object',
            required: ['p256dh', 'auth'],
            additionalProperties: false,
            properties: { p256dh: text, auth: text },
          },
          createdAt: date,
          updatedAt: date,
        },
      },
    };
  return {
    $jsonSchema: {
      bsonType: 'object',
      required: ['_id'],
      additionalProperties: false,
      properties: {
        _id: text,
        userId: text,
        workspaceId: text,
        kind: { enum: ['transition'] },
        version: { bsonType: ['int', 'long', 'double'] },
        ready: { bsonType: 'bool' },
        after: { bsonType: ['objectId', 'string', 'null'] },
        until: date,
      },
    },
  };
}
export const NOTICE_INDEXES: {
  collection: string;
  key: mongo.IndexSpecification;
  options: mongo.CreateIndexesOptions;
}[] = [
  {
    collection: 'notification_preferences',
    key: { userId: 1, workspaceId: 1 },
    options: { unique: true, name: 'notice_preferences_owner' },
  },
  {
    collection: 'notification_reminders',
    key: { state: 1, dueAt: 1, leaseUntil: 1, _id: 1 },
    options: { name: 'reminder_due' },
  },
  {
    collection: 'notification_reminders',
    key: { expiresAt: 1 },
    options: { expireAfterSeconds: 604800, name: 'reminder_expired_retention' },
  },
  {
    collection: 'notification_push_subscriptions',
    key: { userId: 1, workspaceId: 1, deviceId: 1 },
    options: { unique: true, name: 'push_owner_device' },
  },
  {
    collection: 'notification_push_subscriptions',
    key: { endpoint: 1 },
    options: { unique: true, name: 'push_endpoint_owner' },
  },
  {
    collection: 'notifications',
    key: { recipient: 1, workspaceId: 1, category: 1, createdAt: -1, _id: -1 },
    options: { name: 'notification_category_page' },
  },
  {
    collection: 'notifications',
    key: { recipient: 1, presentedAt: 1, createdAt: 1, _id: 1 },
    options: { name: 'notification_pending_presentation' },
  },
  {
    collection: 'notification_outbox',
    key: { workspaceId: 1, state: 1 },
    options: { name: 'notification_restore_invalidation' },
  },
  {
    collection: 'notification_reminders',
    key: { workspaceId: 1, state: 1 },
    options: { name: 'reminder_restore_invalidation' },
  },
  {
    collection: 'weekly_plans',
    key: { workspaceId: 1, _id: 1 },
    options: { name: 'notification_plan_scan' },
  },
  {
    collection: 'goals',
    key: { workspaceId: 1, _id: 1 },
    options: { name: 'notification_goal_scan' },
  },
  {
    collection: 'supervisor_meetings',
    key: { workspaceId: 1, _id: 1 },
    options: { name: 'notification_meeting_scan' },
  },
  {
    collection: 'competition_members',
    key: { userId: 1, workspaceId: 1, status: 1, _id: 1 },
    options: { name: 'notification_competition_scan' },
  },
];
