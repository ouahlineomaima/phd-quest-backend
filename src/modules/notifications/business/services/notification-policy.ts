import { BadRequestException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type {
  NoticePreferences,
  ReminderSettings,
  ReminderKind,
  NoticeChannel,
} from '../../persistence/interfaces/notification.interface';
import {
  NOTICE_CATEGORIES,
  NOTICE_CHANNELS,
  REMINDER_KINDS,
} from '../../persistence/interfaces/notification.interface';
import { dayBoundaries } from '../../../activity/business/services/activity-calendar';
import { localDateAt } from '../../../../common/application-clock';

export const noticeKey = (...parts: string[]) =>
  createHash('sha256').update(JSON.stringify(parts)).digest('hex');
export const WEEKLY_STREAK_MILESTONES = [2, 4, 8, 12, 26, 52] as const;
export const STREAK_MILESTONES = [3, 7, 14, 30, 60, 100, 365] as const;
export const defaultReminderSound = () => ({
  enabled: true,
  style: 'soft-bell' as const,
  volume: 50,
});
export const defaultCelebrations = () => ({
  soundEnabled: true,
  style: 'achievement' as const,
  volume: 60,
  confettiEnabled: true,
});
export function defaultPreferences(userId: string, workspaceId: string): NoticePreferences {
  return {
    _id: noticeKey(userId, workspaceId),
    userId,
    workspaceId,
    version: 0,
    categories: Object.fromEntries(
      NOTICE_CATEGORIES.map((c) => [c, { inApp: true, desktop: false, email: false, push: false }]),
    ) as NoticePreferences['categories'],
    reminders: Object.fromEntries(
      REMINDER_KINDS.map((c) => [c, true]),
    ) as NoticePreferences['reminders'],
    leadMinutes: 60,
    dailyHour: 18,
    quietStart: 22,
    quietEnd: 8,
  };
}
export function validatePreferences(value: NoticePreferences) {
  const fail = () => {
    throw new BadRequestException('Invalid notification preferences.');
  };
  if (
    !value ||
    Object.keys(value).some(
      (k) =>
        ![
          'version',
          'categories',
          'reminders',
          'leadMinutes',
          'dailyHour',
          'quietStart',
          'quietEnd',
          'reminderSettings',
          'reminderSound',
          'celebrations',
          'desktopDetails',
          'notificationQuiet',
        ].includes(k),
    )
  )
    fail();
  if (!Number.isSafeInteger(value.version) || value.version < 0) fail();
  for (const category of NOTICE_CATEGORIES) {
    const channels = value.categories?.[category];
    if (
      !channels ||
      Object.keys(channels).length !== NOTICE_CHANNELS.length ||
      NOTICE_CHANNELS.some((c) => typeof channels[c] !== 'boolean')
    )
      fail();
  }
  if (
    Object.keys(value.categories).length !== NOTICE_CATEGORIES.length ||
    !value.reminders ||
    Object.keys(value.reminders).some((k) => !REMINDER_KINDS.includes(k as ReminderKind)) ||
    REMINDER_KINDS.some(
      (k) =>
        typeof value.reminders[k] !== 'boolean' &&
        !(['levels', 'defense'].includes(k) && value.reminders[k] === undefined),
    )
  )
    fail();
  if (![15, 30, 60, 120, 1440].includes(value.leadMinutes)) fail();
  if (
    [value.dailyHour, value.quietStart, value.quietEnd].some(
      (v) => !Number.isInteger(v) || v < 0 || v > 23,
    )
  )
    fail();
  if (value.reminderSettings !== undefined) validateReminderSettings(value.reminderSettings);
  if (value.reminderSound !== undefined) {
    const s = value.reminderSound;
    if (
      !s ||
      Object.keys(s).length !== 3 ||
      Object.keys(s).some((k) => !['enabled', 'style', 'volume'].includes(k)) ||
      typeof s.enabled !== 'boolean' ||
      !['soft-bell', 'digital-pulse', 'warm-chime', 'attention'].includes(s.style) ||
      !Number.isInteger(s.volume) ||
      s.volume < 0 ||
      s.volume > 100
    )
      fail();
  }
  if (value.desktopDetails !== undefined && typeof value.desktopDetails !== 'boolean') fail();
  if (value.notificationQuiet !== undefined) {
    const q = value.notificationQuiet;
    if (
      !q ||
      Object.keys(q).length !== 3 ||
      Object.keys(q).some((k) => !['enabled', 'start', 'end'].includes(k)) ||
      typeof q.enabled !== 'boolean' ||
      ![q.start, q.end].every((v) => typeof v === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v))
    )
      fail();
  }
  if (value.celebrations !== undefined) {
    const c = value.celebrations;
    if (
      !c ||
      Object.keys(c).length !== 4 ||
      Object.keys(c).some(
        (k) => !['soundEnabled', 'style', 'volume', 'confettiEnabled'].includes(k),
      ) ||
      typeof c.soundEnabled !== 'boolean' ||
      typeof c.confettiEnabled !== 'boolean' ||
      !['achievement', 'chime', 'level-up', 'triumph'].includes(c.style) ||
      !Number.isInteger(c.volume) ||
      c.volume < 0 ||
      c.volume > 100
    )
      fail();
  }
  return value;
}
export function defaultReminderSettings(timezone = 'UTC'): ReminderSettings {
  return {
    enabled: true,
    timezone,
    quietEnabled: true,
    quietStart: '22:00',
    quietEnd: '08:00',
    rules: Object.fromEntries(
      REMINDER_KINDS.map((kind) => [
        kind,
        {
          time: kind === 'streak' ? '21:00' : '18:00',
          leadMinutes:
            kind === 'defense'
              ? [43200, 10080]
              : kind === 'levels'
                ? [10080, 1440]
                : kind === 'meetings'
                  ? [1440, 60]
                  : ['goals', 'competitions'].includes(kind)
                    ? [1440]
                    : [],
          channels: { inApp: true, desktop: false, email: false, push: false },
        },
      ]),
    ) as ReminderSettings['rules'],
  };
}
export function reminderSettings(prefs: NoticePreferences, timezone = 'UTC'): ReminderSettings {
  if (prefs.reminderSettings)
    return {
      ...prefs.reminderSettings,
      rules: { ...defaultReminderSettings(timezone).rules, ...prefs.reminderSettings.rules },
    };
  const settings = defaultReminderSettings(timezone);
  if (prefs.version > 0) {
    settings.quietStart = String(prefs.quietStart).padStart(2, '0') + ':00';
    settings.quietEnd = String(prefs.quietEnd).padStart(2, '0') + ':00';
    for (const kind of REMINDER_KINDS) {
      if (kind === 'tasks' || kind === 'weekly')
        settings.rules[kind].time = String(prefs.dailyHour).padStart(2, '0') + ':00';
      if (['goals', 'meetings', 'competitions'].includes(kind))
        settings.rules[kind].leadMinutes = [prefs.leadMinutes];
      if (!['levels', 'defense'].includes(kind))
        settings.rules[kind].channels = { ...prefs.categories.reminders };
    }
  }
  return settings;
}
export function validateReminderSettings(value: ReminderSettings) {
  const fail = () => {
    throw new BadRequestException(
      'Invalid reminder settings. Use a valid timezone, HH:MM times and at most three distinct lead times (up to 30 days for roadmap reminders).',
    );
  };
  const keys = (v: unknown, expected: string[]) =>
    !!v &&
    typeof v === 'object' &&
    !Array.isArray(v) &&
    Object.keys(v).length === expected.length &&
    Object.keys(v).every((k) => expected.includes(k));
  const time = (v: unknown) => typeof v === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v);
  if (
    !keys(value, ['enabled', 'timezone', 'quietEnabled', 'quietStart', 'quietEnd', 'rules']) ||
    typeof value.enabled !== 'boolean' ||
    typeof value.quietEnabled !== 'boolean' ||
    !time(value.quietStart) ||
    !time(value.quietEnd) ||
    typeof value.timezone !== 'string' ||
    value.timezone.length > 100 ||
    !/^[A-Za-z_]+(?:\/[A-Za-z0-9_+.-]+)*$/.test(value.timezone)
  )
    fail();
  try {
    new Intl.DateTimeFormat('en', { timeZone: value.timezone }).format(new Date(0));
  } catch {
    fail();
  }
  if (
    !value.rules ||
    Object.keys(value.rules).some((k) => !REMINDER_KINDS.includes(k as ReminderKind)) ||
    REMINDER_KINDS.some((k) => !['levels', 'defense'].includes(k) && !value.rules[k])
  )
    fail();
  for (const kind of REMINDER_KINDS) {
    const rule =
        value.rules[kind] === undefined
          ? defaultReminderSettings(value.timezone).rules[kind]
          : value.rules[kind],
      event = ['goals', 'meetings', 'competitions', 'levels', 'defense'].includes(kind);
    if (
      !keys(rule, ['time', 'leadMinutes', 'channels']) ||
      !time(rule.time) ||
      !Array.isArray(rule.leadMinutes) ||
      rule.leadMinutes.length > 3 ||
      (event && !rule.leadMinutes.length) ||
      (!event && rule.leadMinutes.length) ||
      new Set(rule.leadMinutes).size !== rule.leadMinutes.length ||
      rule.leadMinutes.some(
        (v) =>
          !Number.isInteger(v) ||
          v < 1 ||
          v > (['levels', 'defense'].includes(kind) ? 43200 : 10080),
      ) ||
      !keys(rule.channels, [...NOTICE_CHANNELS]) ||
      NOTICE_CHANNELS.some((c) => typeof rule.channels[c] !== 'boolean')
    )
      fail();
  }
  return value;
}
export function reminderChannels(prefs: NoticePreferences, kind: ReminderKind, timezone = 'UTC') {
  const settings = reminderSettings(prefs, timezone);
  return Object.fromEntries(
    NOTICE_CHANNELS.map((channel) => [
      channel,
      settings.enabled &&
        (prefs.reminders[kind] ?? true) &&
        prefs.categories.reminders[channel] &&
        settings.rules[kind].channels[channel],
    ]),
  ) as Record<NoticeChannel, boolean>;
}
export function reminderPolicyVersion(
  prefs: NoticePreferences,
  kind: ReminderKind,
  timezone = 'UTC',
) {
  const settings = reminderSettings(prefs, timezone);
  return noticeKey(
    String(settings.enabled),
    String(prefs.reminders[kind] ?? true),
    settings.timezone,
    String(settings.quietEnabled),
    settings.quietStart,
    settings.quietEnd,
    JSON.stringify(settings.rules[kind]),
    JSON.stringify(prefs.categories.reminders),
  );
}
export function reminderQuiet(at: Date, prefs: NoticePreferences, timezone = 'UTC') {
  const settings = reminderSettings(prefs, timezone);
  if (!settings.quietEnabled || settings.quietStart === settings.quietEnd) return false;
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: settings.timezone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(at);
  const current =
    Number(parts.find((p) => p.type === 'hour')!.value) * 60 +
    Number(parts.find((p) => p.type === 'minute')!.value);
  const minute = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  const start = minute(settings.quietStart),
    end = minute(settings.quietEnd);
  return start < end ? current >= start && current < end : current >= start || current < end;
}
export function quiet(at: Date, timezone: string, prefs: NoticePreferences) {
  if (prefs.notificationQuiet) {
    const q = prefs.notificationQuiet;
    if (!q.enabled) return false;
    return reminderQuiet(
      at,
      {
        ...prefs,
        reminderSettings: {
          ...defaultReminderSettings(timezone),
          quietStart: q.start,
          quietEnd: q.end,
        },
      },
      timezone,
    );
  }
  const hour = Number(
    new Intl.DateTimeFormat('en', { timeZone: timezone, hour: 'numeric', hourCycle: 'h23' }).format(
      at,
    ),
  );
  return prefs.quietStart === prefs.quietEnd
    ? false
    : prefs.quietStart < prefs.quietEnd
      ? hour >= prefs.quietStart && hour < prefs.quietEnd
      : hour >= prefs.quietStart || hour < prefs.quietEnd;
}
// Find a real UTC minute in the local calendar day. Missing DST minutes move forward;
// repeated local times select the first occurrence. No fixed 24-hour arithmetic.
export function scheduledHour(date: string, hour: number, timezone: string): Date {
  return scheduledTime(date, String(hour).padStart(2, '0') + ':00', timezone);
}
export function scheduledTime(date: string, time: string, timezone: string): Date {
  const [start, end] = dayBoundaries([date], timezone);
  const formatter = new Intl.DateTimeFormat('en', {
    timeZone: timezone,
    hour: 'numeric',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  for (let ms = start.getTime(); ms < end.getTime(); ms += 60000) {
    const at = new Date(ms);
    const parts = formatter.formatToParts(at);
    const minute =
      Number(parts.find((p) => p.type === 'hour')!.value) * 60 +
      Number(parts.find((p) => p.type === 'minute')!.value);
    if (minute >= Number(time.slice(0, 2)) * 60 + Number(time.slice(3))) return at;
  }
  return end;
}
export function currentDate(now: Date, timezone: string) {
  return localDateAt(now, timezone);
}
export function pushEndpoint(value: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new BadRequestException('Invalid push endpoint.');
  }
  const host = url.hostname.toLowerCase();
  // Exact provider-controlled domains only; no arbitrary host, port, userinfo or redirects.
  const allowed =
    host === 'fcm.googleapis.com' ||
    host === 'updates.push.services.mozilla.com' ||
    host === 'web.push.apple.com' ||
    host.endsWith('.notify.windows.com');
  if (
    !allowed ||
    url.protocol !== 'https:' ||
    url.port ||
    url.username ||
    url.password ||
    url.hash ||
    value.length > 2048
  )
    throw new BadRequestException('Unsupported push endpoint.');
  return url.href;
}
