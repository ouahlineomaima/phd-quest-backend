import { Injectable, ConflictException, BadRequestException } from '@nestjs/common';
import { SocialRepository } from '../../../social/persistence/repositories/social.repository';
import { AuthSettings } from '../../../../auth/auth-settings';
import type { AuthenticatedIdentity } from '../../../auth/api/contracts/auth-context';
import type {
  NoticePreferences,
  PushRecord,
} from '../../persistence/interfaces/notification.interface';
import type {
  NotificationPreferencesDto,
  PushSubscriptionDto,
  MapAppearanceDto,
} from '../../api/dtos/notification-preferences.dto';
import {
  defaultPreferences,
  noticeKey,
  pushEndpoint,
  validatePreferences,
  reminderSettings,
  reminderPolicyVersion,
  defaultCelebrations,
  defaultReminderSettings,
  defaultReminderSound,
} from './notification-policy';
import { REMINDER_KINDS } from '../../persistence/interfaces/notification.interface';
import type { ResetNotificationsDto } from '../../api/dtos/notification-preferences.dto';
import { ECDH } from 'node:crypto';

@Injectable()
export class NotificationPreferencesService {
  constructor(
    readonly repo: SocialRepository,
    private readonly settings: AuthSettings,
  ) {}
  async readMapAppearance(identity: AuthenticatedIdentity) {
    return this.repo.read(async (session) => {
      const workspaceId = await this.repo.workspace(identity.userId, session);
      const value = await this.repo.connection
        .collection<NoticePreferences>('notification_preferences')
        .findOne(
          { _id: noticeKey(identity.userId, workspaceId) },
          { session, projection: { mapAppearance: 1, mapAppearanceVersion: 1 } },
        );
      return {
        appearance: value?.mapAppearance ?? 'fantasy-game',
        version: value?.mapAppearanceVersion ?? 0,
      };
    });
  }
  async saveMapAppearance(identity: AuthenticatedIdentity, input: MapAppearanceDto) {
    if (
      !Number.isSafeInteger(input.version) ||
      input.version < 0 ||
      !['fantasy-game', 'anime-adventure', 'normal'].includes(input.appearance)
    )
      throw new BadRequestException('Invalid map appearance.');
    return this.repo.write(identity, async (session) => {
      const workspaceId = await this.repo.workspace(identity.userId, session);
      const records = this.repo.connection.collection<NoticePreferences>(
        'notification_preferences',
      );
      const _id = noticeKey(identity.userId, workspaceId);
      const previous = await records.findOne({ _id }, { session });
      if ((previous?.mapAppearanceVersion ?? 0) !== input.version)
        throw new ConflictException('Map appearance changed. Reload before saving.');
      await records.replaceOne(
        { _id },
        {
          ...(previous ?? defaultPreferences(identity.userId, workspaceId)),
          mapAppearance: input.appearance,
          mapAppearanceVersion: input.version + 1,
        },
        { session, upsert: true },
      );
      return { appearance: input.appearance, version: input.version + 1 };
    });
  }
  async read(identity: AuthenticatedIdentity) {
    return this.repo.read(async (session) => {
      const workspaceId = await this.repo.workspace(identity.userId, session);
      const value =
        (await this.repo.connection
          .collection<NoticePreferences>('notification_preferences')
          .findOne({ _id: noticeKey(identity.userId, workspaceId) }, { session })) ??
        defaultPreferences(identity.userId, workspaceId);
      const {
        _id: _id,
        userId: _userId,
        workspaceId: _workspaceId,
        reminderChangedAt: _changed,
        ...preferences
      } = value;
      const options = this.settings.value.notifications;
      return {
        ...preferences,
        reminders: {
          ...defaultPreferences(identity.userId, workspaceId).reminders,
          ...value.reminders,
        },
        celebrations: value.celebrations ?? defaultCelebrations(),
        reminderSound: value.reminderSound ?? defaultReminderSound(),
        desktopDetails: value.desktopDetails ?? false,
        notificationQuiet: value.notificationQuiet ?? {
          enabled: value.quietStart !== value.quietEnd,
          start: String(value.quietStart).padStart(2, '0') + ':00',
          end: String(value.quietEnd).padStart(2, '0') + ':00',
        },
        timezones: [...new Set(['UTC', ...Intl.supportedValuesOf('timeZone')])],
        reminderSettings: reminderSettings(value, identity.user.timezone),
        reminderCapabilities: { weeklyReviewCompletion: false, roadmapDeadlines: true },
        timezone: identity.user.timezone,
        emailAvailable: options.emailEnabled,
        pushAvailable: options.pushEnabled,
        vapidPublicKey: options.pushEnabled ? options.vapidPublicKey : null,
        // Status only, scoped to this authenticated session; never expose endpoints/keys.
        pushConnectedDeviceIds: options.pushEnabled
          ? (
              await this.repo.connection
                .collection<PushRecord>('notification_push_subscriptions')
                .find(
                  { userId: identity.userId, workspaceId, sessionId: identity.sessionId },
                  { session, projection: { _id: 0, deviceId: 1 } },
                )
                .limit(5)
                .toArray()
            ).map((row) => row.deviceId)
          : [],
      };
    });
  }
  async save(identity: AuthenticatedIdentity, input: NotificationPreferencesDto) {
    validatePreferences(input as NoticePreferences);
    return this.repo.write(identity, async (session) => {
      const workspaceId = await this.repo.workspace(identity.userId, session),
        _id = noticeKey(identity.userId, workspaceId);
      const records = this.repo.connection.collection<NoticePreferences>(
        'notification_preferences',
      );
      const previous = await records.findOne({ _id }, { session });
      if ((previous?.version ?? 0) !== input.version)
        throw new ConflictException('Preferences changed. Reload before saving.');
      const next = {
        ...defaultPreferences(identity.userId, workspaceId),
        ...input,
        reminders: {
          ...defaultPreferences(identity.userId, workspaceId).reminders,
          ...input.reminders,
        },
        version: input.version + 1,
        reminderChangedAt: previous?.reminderChangedAt ?? {},
        celebrations: input.celebrations ?? previous?.celebrations ?? defaultCelebrations(),
        reminderSound: input.reminderSound ?? previous?.reminderSound ?? defaultReminderSound(),
        desktopDetails: input.desktopDetails ?? previous?.desktopDetails ?? false,
        notificationQuiet: input.notificationQuiet ??
          previous?.notificationQuiet ?? {
            enabled: input.quietStart !== input.quietEnd,
            start: String(input.quietStart).padStart(2, '0') + ':00',
            end: String(input.quietEnd).padStart(2, '0') + ':00',
          },
        mapAppearance: previous?.mapAppearance ?? 'fantasy-game',
        mapAppearanceVersion: previous?.mapAppearanceVersion ?? 0,
      };
      next.reminderSettings =
        input.reminderSettings ??
        previous?.reminderSettings ??
        reminderSettings(next, identity.user.timezone);
      next.reminderSettings = reminderSettings(next, identity.user.timezone);
      const old = previous ?? defaultPreferences(identity.userId, workspaceId);
      const changed = REMINDER_KINDS.filter(
        (kind) =>
          reminderPolicyVersion(old, kind, identity.user.timezone) !==
          reminderPolicyVersion(next, kind, identity.user.timezone),
      );
      for (const kind of changed) next.reminderChangedAt[kind] = this.repo.clock.now();
      await records.replaceOne({ _id }, next, { session, upsert: true });
      if (changed.length) {
        await this.repo.connection.collection('notification_reminders').updateMany(
          {
            userId: identity.userId,
            workspaceId,
            kind: { $in: changed },
            state: { $in: ['pending', 'processing'] },
          },
          { $set: { state: 'obsolete', leaseUntil: null, leaseToken: null } },
          { session },
        );
        await this.repo.collection('notification_outbox').updateMany(
          {
            workspaceId,
            reminderKind: { $in: changed },
            state: { $in: ['pending', 'processing'] },
          },
          { $set: { state: 'obsolete', leaseUntil: null, leaseToken: null } },
          { session },
        );
      }
      return { saved: true, version: next.version };
    });
  }
  async reset(identity: AuthenticatedIdentity, input: ResetNotificationsDto) {
    const p = await this.read(identity);
    if (p.version !== input.version)
      throw new ConflictException('Preferences changed. Reload before resetting.');
    const defaults = defaultPreferences(identity.userId, '');
    const next: NotificationPreferencesDto = {
      version: p.version,
      categories: p.categories,
      reminders: p.reminders,
      leadMinutes: p.leadMinutes,
      dailyHour: p.dailyHour,
      quietStart: p.quietStart,
      quietEnd: p.quietEnd,
      reminderSettings: p.reminderSettings,
      celebrations: p.celebrations,
      reminderSound: p.reminderSound,
      desktopDetails: p.desktopDetails,
      notificationQuiet: p.notificationQuiet,
    };
    if (input.scope === 'notifications')
      Object.assign(next, {
        categories: defaults.categories,
        quietStart: 22,
        quietEnd: 8,
        notificationQuiet: { enabled: true, start: '22:00', end: '08:00' },
        celebrations: defaultCelebrations(),
        desktopDetails: false,
      });
    else
      Object.assign(next, {
        reminders: defaults.reminders,
        leadMinutes: 60,
        dailyHour: 18,
        reminderSettings: defaultReminderSettings(input.timezone ?? p.reminderSettings.timezone),
        reminderSound: defaultReminderSound(),
      });
    await this.save(identity, next);
    return this.read(identity);
  }
  async subscribe(identity: AuthenticatedIdentity, input: PushSubscriptionDto) {
    if (!this.settings.value.notifications.pushEnabled)
      throw new BadRequestException('Web Push is not configured.');
    const endpoint = pushEndpoint(input.endpoint);
    const publicKey = Buffer.from(input.p256dh, 'base64url');
    if (
      publicKey.length !== 65 ||
      publicKey[0] !== 4 ||
      Buffer.from(input.auth, 'base64url').length !== 16
    )
      throw new BadRequestException('Invalid push keys.');
    try {
      ECDH.convertKey(publicKey, 'prime256v1');
    } catch {
      throw new BadRequestException('Invalid push public key.');
    }
    return this.repo
      .write(identity, async (session) => {
        const workspaceId = await this.repo.workspace(identity.userId, session),
          records = this.repo.connection.collection<PushRecord>('notification_push_subscriptions');
        const owner = { userId: identity.userId, workspaceId };
        const prior = await records.find(owner, { session }).limit(5).toArray();
        const now = this.repo.clock.now();
        if (prior.length) {
          const { Types } = await import('mongoose');
          const valid = await this.repo.connection
            .collection('auth_sessions')
            .find(
              {
                _id: { $in: prior.map((r) => new Types.ObjectId(r.sessionId)) },
                userId: new Types.ObjectId(identity.userId),
                credentialVersion: identity.credentialVersion,
                revokedAt: null,
                idleExpiresAt: { $gt: now },
                absoluteExpiresAt: { $gt: now },
              },
              { session, projection: { _id: 1 } },
            )
            .limit(5)
            .toArray();
          const active = new Set(valid.map((s) => String(s._id))),
            stale = prior.filter((r) => !active.has(r.sessionId));
          if (stale.length)
            await records.deleteMany(
              { ...owner, _id: { $in: stale.map((r) => r._id) } },
              { session },
            );
        }
        const existing = await records.findOne({ endpoint }, { session });
        if (
          existing &&
          (existing.userId !== identity.userId || existing.workspaceId !== workspaceId)
        )
          throw new ConflictException(
            'This browser subscription belongs to another account. Disable it there first.',
          );
        const _id = noticeKey(identity.userId, workspaceId, input.deviceId),
          old = await records.findOne({ _id }, { session });
        if (!old && (await records.countDocuments(owner, { session })) >= 5)
          throw new BadRequestException('At most five browser subscriptions are supported.');
        await records.replaceOne(
          { _id },
          {
            ...owner,
            sessionId: identity.sessionId,
            deviceId: input.deviceId,
            endpoint,
            keys: { p256dh: input.p256dh, auth: input.auth },
            createdAt: old?.createdAt ?? now,
            updatedAt: now,
          },
          { session, upsert: true },
        );
        return { saved: true };
      })
      .catch((error: unknown) => {
        if (error && typeof error === 'object' && 'code' in error && error.code === 11000)
          throw new ConflictException('This browser subscription is already enrolled.', {
            cause: error,
          });
        throw error;
      });
  }
  remove(identity: AuthenticatedIdentity, deviceId: string) {
    return this.repo.write(identity, async (session) => {
      const workspaceId = await this.repo.workspace(identity.userId, session);
      await this.repo.connection
        .collection('notification_push_subscriptions')
        .deleteOne({ userId: identity.userId, workspaceId, deviceId }, { session });
      return { removed: true };
    });
  }
}
