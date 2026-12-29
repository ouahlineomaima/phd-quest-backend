import { Injectable } from '@nestjs/common';
import { Types } from 'mongoose';
import { AuthSettings } from '../../../../auth/auth-settings';
import { SocialRepository } from '../../../social/persistence/repositories/social.repository';
import type {
  PushRecord,
  NotificationTransition,
} from '../../persistence/interfaces/notification.interface';
import type { SocialNotification } from '../../../social/persistence/interfaces/social.interface';
import { pushEndpoint } from './notification-policy';
export class PushCooldown extends Error {
  constructor(readonly until: Date) {
    super('Push delivery deferred.');
  }
}
export const PUSH_SENDER = Symbol('PUSH_SENDER');
export type PushSender = (
  subscription: Pick<PushRecord, 'endpoint' | 'keys'>,
  payload: string,
  options: Record<string, unknown>,
) => Promise<{ statusCode: number }>;
export const defaultPushSender: PushSender = async (subscription, payload, options) => {
  const endpoint = pushEndpoint(subscription.endpoint);
  if (Buffer.byteLength(payload) > 1024) throw new Error('PUSH_PAYLOAD_TOO_LARGE');
  const name = 'web-push';
  const lib = (await import(name)) as {
    generateRequestDetails: (
      subscription: Pick<PushRecord, 'endpoint' | 'keys'>,
      payload: string,
      options: Record<string, unknown>,
    ) => { headers: Record<string, string | number>; body?: Buffer };
  };
  // Keep standards encryption/VAPID in the maintained library. Its default HTTP
  // adapter buffers provider bodies and uses a socket-only timeout. Native fetch
  // gives this adapter a total deadline, refused redirects and an unread body.
  const request = lib.generateRequestDetails({ ...subscription, endpoint }, payload, options);
  if (request.body && request.body.byteLength > 4096) throw new Error('PUSH_PAYLOAD_TOO_LARGE');
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: Object.fromEntries(
      Object.entries(request.headers).map(([key, value]) => [key, String(value)]),
    ),
    body: request.body ? new Uint8Array(request.body) : undefined,
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  });
  await response.body?.cancel();
  if (!response.ok)
    throw Object.assign(new Error('PUSH_PROVIDER_REJECTED'), {
      statusCode: response.status,
      headers: { 'retry-after': response.headers.get('retry-after') ?? '' },
    });
  return { statusCode: response.status };
};
import { Inject } from '@nestjs/common';
@Injectable()
export class PushDeliveryService {
  constructor(
    private readonly repo: SocialRepository,
    private readonly settings: AuthSettings,
    @Inject(PUSH_SENDER) private readonly send: PushSender,
  ) {}
  async deliver(
    notification: SocialNotification,
    delivered: readonly string[] = [],
    acknowledge: (id: string) => Promise<void> = async () => {},
  ) {
    const options = this.settings.value.notifications;
    if (!options.pushEnabled) return 'disabled' as const;
    const subscriptions = this.repo.connection.collection<PushRecord>(
      'notification_push_subscriptions',
    );
    const rows = await subscriptions
      .find({
        userId: notification.recipient,
        ...(notification.workspaceId ? { workspaceId: notification.workspaceId } : {}),
      })
      .limit(5)
      .toArray();
    let sent = delivered.length;
    for (const row of rows) {
      if (delivered.includes(row._id)) continue;
      const now = this.repo.clock.now();
      // Subscriptions do not outlive the login which enrolled them. Logout/revocation/
      // expiration blocks delivery, including on shared devices and closed browsers.
      const user = await this.repo.connection.collection('auth_users').findOne(
        {
          _id: new Types.ObjectId(row.userId),
          status: 'active',
          emailVerifiedAt: { $type: 'date' },
        },
        { projection: { credentialVersion: 1 } },
      );
      const active =
        !!user &&
        (await this.repo.connection.collection('auth_sessions').findOne(
          {
            _id: new Types.ObjectId(row.sessionId),
            userId: new Types.ObjectId(row.userId),
            credentialVersion: user.credentialVersion,
            revokedAt: null,
            idleExpiresAt: { $gt: now },
            absoluteExpiresAt: { $gt: now },
          },
          { projection: { _id: 1 } },
        ));
      if (!active) {
        await subscriptions.deleteOne({ _id: row._id, sessionId: row.sessionId });
        continue;
      }
      pushEndpoint(row.endpoint);
      const controls = this.repo.connection.collection<NotificationTransition>(
          'notification_transitions',
        ),
        provider = 'push-cooldown:' + new URL(row.endpoint).hostname;
      const cooldown = await controls.findOne({ _id: provider });
      if (cooldown?.until && cooldown.until > now) throw new PushCooldown(cooldown.until);
      try {
        await this.send(
          { endpoint: row.endpoint, keys: row.keys },
          JSON.stringify({
            id: notification._id,
            title: 'PhD Quest',
            body: 'You have a research update.',
            route: '/app/notifications',
          }),
          {
            TTL: 3600,
            timeout: 5000,
            urgency: 'normal',
            vapidDetails: {
              subject: options.vapidSubject,
              publicKey: options.vapidPublicKey,
              privateKey: options.vapidPrivateKey,
            },
          },
        );
        await acknowledge(row._id);
        sent++;
      } catch (error) {
        const code = (error as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) {
          await subscriptions.deleteOne({ _id: row._id });
          continue;
        }
        if (code === 429) {
          const header = (error as { headers?: Record<string, string> }).headers?.['retry-after'];
          const delay =
            header && /^\d+$/.test(header)
              ? Number(header) * 1000
              : header
                ? Date.parse(header) - now.getTime()
                : 60000;
          const until = new Date(
            now.getTime() +
              Math.max(
                60000,
                Number.isFinite(delay) && delay < 8.64e15 - now.getTime() ? delay : 60000,
              ),
          );
          await controls.updateOne({ _id: provider }, { $max: { until } }, { upsert: true });
          throw new PushCooldown(until);
        }
        // An interrupted request can already have been accepted. Do not retry blindly.
        throw new Error('PUSH_DELIVERY_UNCONFIRMED', { cause: error });
      }
    }
    return sent ? ('sent' as const) : ('no-active-subscriptions' as const);
  }
}
