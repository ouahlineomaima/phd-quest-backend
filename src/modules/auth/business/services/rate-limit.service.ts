import { createHmac } from 'node:crypto';
import { HttpException, Injectable } from '@nestjs/common';
import { AuthClock, AuthSettings, RateAction } from '../../../../auth/auth-settings';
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
    const limits = this.settings.value.rateLimits[action],
      now = this.clock.now().getTime(),
      start = Math.floor(now / limits.windowMs) * limits.windowMs;
    for (const [kind, value, limit] of [
      ['ip', source, limits.ip],
      ['account', account, limits.account],
    ] as const) {
      if (!value || !limit) continue;
      const bucketKey = createHmac('sha256', this.settings.value.rateKey)
        .update(action + ':' + kind + ':' + value)
        .digest('hex');
      const count = await this.repository.incrementRate(
        bucketKey,
        new Date(start),
        new Date(start + 2 * limits.windowMs),
      );
      if (count > limit) {
        this.events.record('rate_limited');
        throw new HttpException(
          {
            code: 'AUTH_RATE_LIMITED',
            message: 'Too many authentication attempts. Try again later.',
            details: { retryAfterSeconds: Math.ceil((start + limits.windowMs - now) / 1000) },
          },
          429,
        );
      }
    }
  }
}
