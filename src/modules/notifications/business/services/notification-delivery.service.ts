import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { SocialRepository } from '../../../social/persistence/repositories/social.repository';
import {
  EMAIL_DELIVERY,
  EmailDeliveryError,
} from '../../../email/business/services/email-delivery';
import type { EmailDelivery } from '../../../email/business/services/email-delivery';
import { AuthSettings } from '../../../../auth/auth-settings';
import { socialEmail } from '../../../email/business/services/social-email';
import { Types } from 'mongoose';
import type { SocialNotification } from '../../../social/persistence/interfaces/social.interface';
import { EmailDeferred } from '../../../email/business/services/email-budget.service';
import {
  defaultPreferences,
  noticeKey,
  quiet,
  reminderChannels,
  reminderQuiet,
} from './notification-policy';
import type { NoticePreferences } from '../../persistence/interfaces/notification.interface';
import { PushDeliveryService, PushCooldown } from './push-delivery.service';
import { NotificationsService } from './notifications.service';
import type { AuthenticatedIdentity } from '../../../auth/api/contracts/auth-context';
import { brandedEmail } from '../../../email/business/services/branded-email';
import { escapeHtml } from '../../../email/business/services/auth-email';
@Injectable()
export class NotificationDeliveryService {
  constructor(
    private readonly repo: SocialRepository,
    @Inject(EMAIL_DELIVERY) private readonly delivery: EmailDelivery,
    private readonly settings: AuthSettings,
    private readonly push: PushDeliveryService,
    private readonly notices: NotificationsService,
  ) {}
  async current(notification: SocialNotification) {
    if (notification.type.startsWith('research-'))
      return this.notices.researchCurrent(
        { userId: notification.recipient } as AuthenticatedIdentity,
        notification,
      );
    if (notification.type === 'friend-request')
      return !!(await this.repo.collection('friendships').findOne({
        _id: notification.reference,
        recipient: notification.recipient,
        status: 'pending',
        version: notification.version,
      }));
    if (notification.type === 'competition-invitation')
      return (
        !!(await this.repo.collection('competition_members').findOne({
          competitionId: notification.reference,
          userId: notification.recipient,
          status: 'invited',
          version: notification.version,
        })) &&
        !!(await this.repo.collection('competitions').findOne({
          _id: notification.reference,
          state: 'scheduled',
          version: notification.version,
          startsAt: { $gt: this.repo.clock.now() },
        }))
      );
    if (notification.type.startsWith('friend-')) {
      const status =
        notification.type === 'friend-accepted'
          ? 'accepted'
          : notification.type === 'friend-declined'
            ? 'declined'
            : 'cancelled';
      return !!(await this.repo.collection('friendships').findOne({
        _id: notification.reference,
        users: notification.recipient,
        status,
        version: notification.version,
      }));
    }
    return !!(await this.repo.collection('competitions').findOne({
      _id: notification.reference,
      version: notification.version,
      state:
        notification.type === 'competition-started'
          ? 'active'
          : { $in: ['completed', 'cancelled'] },
    }));
  }
  async drain(limit = 10) {
    const options = this.settings.value.notifications;
    if (!options.emailEnabled && !options.pushEnabled) return { handled: 0 };
    // Legacy email jobs have no channel. Preserve them without admitting Push
    // while disabled, or email while its release gate is off.
    const channelFilter = !options.emailEnabled
      ? { channel: 'push' as const }
      : !options.pushEnabled
        ? { channel: { $ne: 'push' as const } }
        : {};
    let handled = 0;
    for (let i = 0; i < Math.min(20, Math.max(0, limit)); i++) {
      const now = this.repo.clock.now(),
        token = randomUUID();
      const job = await this.repo.collection('notification_outbox').findOneAndUpdate(
        {
          ...channelFilter,
          $or: [
            { state: 'pending', nextAttemptAt: { $lte: now } },
            { state: 'processing', leaseUntil: { $lte: now } },
          ],
        },
        {
          $set: {
            state: 'processing',
            leaseUntil: new Date(now.getTime() + 120000),
            leaseToken: token,
          },
          $inc: { attempts: 1 },
        },
        { sort: { nextAttemptAt: 1, _id: 1 }, returnDocument: 'after' },
      );
      if (!job) break;
      handled++;
      const finish = async (
        state: 'failed' | 'obsolete' | 'delivered' | 'pending',
        diagnostic?: string,
        providerId?: string,
        deferred?: EmailDeferred,
      ) => {
        await this.repo.collection('notification_outbox').updateOne(
          { _id: job._id, leaseToken: token, state: 'processing' },
          {
            $set: {
              state,
              leaseUntil: null,
              leaseToken: null,
              ...(diagnostic ? { diagnostic } : {}),
              ...(providerId ? { providerId } : {}),
              ...(state === 'delivered' ? { deliveredAt: this.repo.clock.now() } : {}),
              ...(state === 'pending'
                ? {
                    nextAttemptAt:
                      deferred?.until ??
                      new Date(
                        this.repo.clock.now().getTime() +
                          Math.min(3600000, 30000 * 2 ** (job.attempts - 1)),
                      ),
                  }
                : {}),
            },
            ...(deferred ? { $inc: { attempts: -1 } } : {}),
            ...(deferred && !deferred.preserveWindow ? { $unset: { firstAttemptAt: '' } } : {}),
          },
        );
      };
      const notification = await this.repo
        .collection('notifications')
        .findOne({ _id: job.notificationId });
      if (!notification) {
        await finish('obsolete', 'invitation-no-longer-actionable');
        continue;
      }
      let workspaceId: string;
      try {
        workspaceId = await this.repo.read((s) => this.repo.workspace(notification.recipient, s));
        if (notification.workspaceId && notification.workspaceId !== workspaceId) {
          await finish('obsolete', 'workspace-unavailable');
          continue;
        }
        if (!(await this.current(notification))) {
          await finish('obsolete', 'source-no-longer-actionable');
          continue;
        }
      } catch (error) {
        if (error instanceof NotFoundException) {
          await finish('obsolete', 'recipient-unavailable');
          continue;
        }
        throw error;
      }
      const prefs =
        (await this.repo.connection
          .collection<NoticePreferences>('notification_preferences')
          .findOne({ _id: noticeKey(notification.recipient, workspaceId) })) ??
        defaultPreferences(notification.recipient, workspaceId);
      const category = notification.category ?? 'social',
        channel = job.channel ?? 'email';
      const channels = notification.reminderKind
        ? reminderChannels(prefs, notification.reminderKind)
        : prefs.categories[category];
      if (!channels[channel]) {
        await finish('obsolete', 'channel-disabled');
        continue;
      }
      const recipient = await this.repo.read((s) => this.repo.user(notification.recipient, s));
      if (
        notification.reminderKind
          ? reminderQuiet(now, prefs, recipient.timezone)
          : quiet(now, recipient.timezone, prefs)
      ) {
        await this.repo.collection('notification_outbox').updateOne(
          { _id: job._id, leaseToken: token },
          {
            $set: {
              state: 'pending',
              nextAttemptAt: new Date(now.getTime() + 30 * 60000),
              leaseToken: null,
              leaseUntil: null,
            },
            $inc: { attempts: -1 },
          },
        );
        continue;
      }
      if (job.attempts > 6) {
        await finish('failed', 'delivery-attempt-limit');
        continue;
      }
      if (job.firstAttemptAt && now.getTime() - job.firstAttemptAt.getTime() > 23 * 3600000) {
        await finish('failed', 'provider-idempotency-window-expired');
        continue;
      }
      if (!job.firstAttemptAt) {
        const lease = await this.repo
          .collection('notification_outbox')
          .updateOne(
            { _id: job._id, leaseToken: token, state: 'processing' },
            { $set: { firstAttemptAt: now } },
          );
        if (!lease.matchedCount) continue;
      }
      try {
        if (
          !(await this.repo
            .collection('notification_outbox')
            .findOne(
              { _id: job._id, leaseToken: token, state: 'processing' },
              { projection: { _id: 1 } },
            ))
        )
          continue;
        if (job.channel === 'push') {
          const result = await this.push.deliver(
            notification,
            job.pushDelivered ?? [],
            async (id) => {
              const saved = await this.repo
                .collection('notification_outbox')
                .updateOne(
                  { _id: job._id, leaseToken: token, state: 'processing' },
                  { $addToSet: { pushDelivered: id } },
                );
              if (!saved.matchedCount) throw new Error('DELIVERY_LEASE_LOST');
            },
          );
          await finish(
            result === 'sent' ? 'delivered' : 'obsolete',
            result === 'sent' ? undefined : result,
          );
          continue;
        }
        const user = await this.repo.read((s) => this.repo.user(notification.recipient, s));
        const actor = /^[a-f0-9]{24}$/.test(notification.actor)
          ? await this.repo.connection
              .collection('auth_users')
              .findOne(
                { _id: new Types.ObjectId(notification.actor) },
                { projection: { displayName: 1 } },
              )
          : null;
        const competition =
          notification.type === 'competition-invitation'
            ? await this.repo.collection('competitions').findOne({ _id: notification.reference })
            : null;
        const message =
          notification.type.startsWith('research-') ||
          !['friend-request', 'competition-invitation'].includes(notification.type)
            ? {
                to: user.emailNormalized,
                subject: 'PhD Quest — ' + notification.title,
                text:
                  notification.title +
                  '\n' +
                  (notification.description ?? '') +
                  '\n' +
                  this.settings.value.origin +
                  '/app/notifications',
                html: brandedEmail(
                  notification.title,
                  '<p>' + escapeHtml(notification.description ?? '') + '</p>',
                  this.settings.value.origin + '/app/notifications',
                  'View notifications',
                  'Optional updates. Manage delivery in Settings → Notifications.',
                ),
              }
            : socialEmail(
                this.settings.value.origin,
                user.emailNormalized,
                notification,
                String(actor?.displayName ?? 'A researcher'),
                competition,
              );
        const result = await this.delivery.send(message, {
          idempotencyKey: 'phdq-social-' + job._id,
          priority: 'normal',
        });
        await finish('delivered', undefined, result?.providerId);
      } catch (error) {
        if (job.channel === 'push') {
          if (error instanceof PushCooldown)
            await this.repo.collection('notification_outbox').updateOne(
              { _id: job._id, leaseToken: token },
              {
                $set: {
                  state: 'pending',
                  nextAttemptAt: error.until,
                  leaseToken: null,
                  leaseUntil: null,
                },
              },
            );
          else await finish('failed', 'push-delivery-unconfirmed-no-retry');
          continue;
        }
        if (error instanceof EmailDeferred) {
          if (
            !(await this.current(notification)) ||
            (notification.expiresAt && notification.expiresAt <= error.until)
          )
            await finish('obsolete', 'email-deferral-outlives-source');
          else await finish('pending', 'email-budget-deferred', undefined, error);
          continue;
        }
        const permanent = error instanceof EmailDeliveryError && !error.retryable;
        await finish(
          permanent || job.attempts >= 6 ? 'failed' : 'pending',
          error instanceof EmailDeliveryError
            ? 'provider-http-' + error.status
            : 'delivery-unavailable',
        );
      }
    }
    return { handled };
  }
}
