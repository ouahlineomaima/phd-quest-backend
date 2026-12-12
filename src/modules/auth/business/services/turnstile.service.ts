import {
  ForbiddenException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { AuthSettings } from '../../../../auth/auth-settings';
import { AbuseRepository } from '../../persistence/repositories/abuse.repository';
import { AbuseProtection, DAY_MS, SecurityLimit } from './abuse-protection.service';

export const SITEVERIFY_FETCH = Symbol('SITEVERIFY_FETCH');
export type ChallengeAction = 'register' | 'forgot' | 'resend' | 'google';
@Injectable()
export class TurnstileService {
  constructor(
    private readonly settings: AuthSettings,
    private readonly repo: AbuseRepository,
    private readonly protection: AbuseProtection,
    @Inject(SITEVERIFY_FETCH) private readonly request: typeof fetch,
  ) {}
  configuration() {
    const cfg = this.settings.value.security.turnstile;
    return { mode: cfg.mode, siteKey: cfg.mode === 'off' ? null : cfg.siteKey };
  }
  async verify(token: string | undefined, action: ChallengeAction, remoteIp?: string) {
    const cfg = this.settings.value.security.turnstile;
    if (cfg.mode === 'off' || (cfg.mode === 'optional' && !token)) return false;
    const invalid = () =>
      new ForbiddenException({
        code: 'CHALLENGE_REQUIRED',
        message: 'Complete a fresh security check before trying this action again.',
      });
    if (!token || token.length > 2048 || /\s/.test(token)) {
      await this.protection.count('challenge_failed');
      throw invalid();
    }
    const now = this.repo.clock.now(),
      minute = Math.floor(+now / 60000);
    const allowed = await this.repo.transaction(async (tx) => {
      const id = 'challenge-attempt:' + minute;
      await this.repo.bucket(id, new Date(+now + 2 * DAY_MS), tx);
      return (
        await this.repo.records.updateOne(
          { _id: id, total: { $lt: cfg.attempts } },
          { $inc: { total: 1 } },
          { session: tx },
        )
      ).modifiedCount;
    });
    if (!allowed) {
      await this.protection.count('challenge_failed');
      throw new SecurityLimit('CHALLENGE_BUSY', new Date((minute + 1) * 60000), now, 'challenge');
    }
    try {
      // Siteverify's replay detection is eventually consistent. This unique local claim
      // also rejects concurrent/sequential redemption before that state propagates.
      await this.repo.records.insertOne({
        _id: 'challenge:' + this.protection.digest(token),
        kind: 'challenge',
        expiresAt: new Date(+now + 10 * 60000),
      });
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 11000) {
        await this.protection.count('challenge_failed');
        throw invalid();
      }
      throw error;
    }
    let data: unknown;
    try {
      const response = await this.request(
        'https://challenges.cloudflare.com/turnstile/v0/siteverify',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            secret: cfg.secret,
            response: token,
            ...(remoteIp ? { remoteip: remoteIp } : {}),
          }),
          signal: AbortSignal.timeout(8000),
          redirect: 'error',
        },
      );
      if (!response.ok) throw new Error('Siteverify unavailable');
      data = await response.json();
    } catch {
      await this.protection.count('challenge_failed');
      throw new ServiceUnavailableException({
        code: 'CHALLENGE_UNAVAILABLE',
        message:
          'The security check is unavailable. Refresh the challenge and explicitly try again.',
      });
    }
    const value = data as {
      success?: unknown;
      hostname?: unknown;
      action?: unknown;
      challenge_ts?: unknown;
    } | null;
    const issued = typeof value?.challenge_ts === 'string' ? Date.parse(value.challenge_ts) : NaN;
    const checkedAt = +this.repo.clock.now();
    if (
      !value ||
      value.success !== true ||
      value.hostname !== cfg.hostname ||
      value.action !== action ||
      !Number.isFinite(issued) ||
      issued > checkedAt + 30000 ||
      checkedAt - issued > 300000
    ) {
      await this.protection.count('challenge_failed');
      throw invalid();
    }
    await this.protection.count('challenge_passed');
    return true;
  }
}
