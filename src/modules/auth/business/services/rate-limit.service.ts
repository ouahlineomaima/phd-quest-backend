import { createHmac } from 'node:crypto';
import { HttpException, Injectable } from '@nestjs/common';
import { AuthClock, AuthSettings } from '../../../../auth/auth-settings';
import type { RateAction } from '../../../../auth/auth-settings';
import { AuthRepository } from '../../persistence/repositories/auth.repository';
import { AuthEvents } from './auth-events';
@Injectable()
export class AuthRateLimit {
  constructor(
    private readonly repository: AuthRepository,
    private readonly settings: AuthSettings,
    private readonly clock: AuthClock,
    private readonly events: AuthEvents,
  ) {}
  async check(action: RateAction, source: string, account?: string) {
    const grouped = [
      'identity',
      'session_management',
      'read',
      'write',
      'heavy_read',
      'heavy_write',
    ].includes(action);
    const limits = this.settings.value.rateLimits[action],
      now = this.clock.now().getTime(),
      start = Math.floor(now / limits.windowMs) * limits.windowMs;
    for (const [kind, value, limit] of [
      ['ip', source, limits.ip],
      ['account', account, limits.account],
    ] as const) {
      if (!value || !limit) continue;
      const bucketKey = createHmac('sha256', this.settings.value.rateKey)
        .update((grouped ? 'authenticated-v2' : action) + ':' + kind + ':' + value)
        .digest('hex');
      let exceeded: boolean,
        scope: string = action;
      if (grouped) {
        const counts = await this.repository.incrementRateGroup(
          bucketKey,
          new Date(start),
          new Date(start + 2 * limits.windowMs),
          action,
        );
        exceeded = (counts[action] ?? 0) > limit;
        const family =
          action === 'read' || action === 'heavy_read'
            ? 'read'
            : action === 'write' || action === 'heavy_write'
              ? 'write'
              : null;
        if (family) {
          const aggregate = (counts[family] ?? 0) + (counts[`heavy_${family}`] ?? 0);
          if (aggregate > this.settings.value.rateLimits[family][kind]) {
            exceeded = true;
            scope = family;
          }
        }
      } else {
        exceeded =
          (await this.repository.incrementRate(
            bucketKey,
            new Date(start),
            new Date(start + 2 * limits.windowMs),
          )) > limit;
      }
      if (exceeded) {
        this.events.record('rate_limited');
        throw new HttpException(
          {
            code: 'AUTH_RATE_LIMITED',
            message: 'Too many authentication attempts. Try again later.',
            details: {
              retryAfterSeconds: Math.ceil((start + limits.windowMs - now) / 1000),
              rateLimitScope: scope,
              limitedBy: kind,
            },
          },
          429,
        );
      }
    }
  }
}
