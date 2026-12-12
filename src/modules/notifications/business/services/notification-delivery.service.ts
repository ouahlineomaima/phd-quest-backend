import { Inject, Injectable } from '@nestjs/common';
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
@Injectable()
export class NotificationDeliveryService {
  constructor(
    private readonly repo: SocialRepository,
    @Inject(EMAIL_DELIVERY) private readonly delivery: EmailDelivery,
    private readonly settings: AuthSettings,
  ) {}
  async current(notification: SocialNotification) {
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
    return false;
  }
  async drain(limit = 10) {
    let handled = 0;
    for (let i = 0; i < Math.min(20, Math.max(0, limit)); i++) {
      const now = this.repo.clock.now(),
        token = randomUUID();
      const job = await this.repo.collection('notification_outbox').findOneAndUpdate(
        {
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
      if (!notification || !(await this.current(notification))) {
        await finish('obsolete', 'invitation-no-longer-actionable');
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
        const message = socialEmail(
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
        if (error instanceof EmailDeferred) {
          await finish('pending', 'email-budget-deferred', undefined, error);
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
