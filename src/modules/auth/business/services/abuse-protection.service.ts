import { HttpException, Injectable, Logger } from '@nestjs/common';
import { createHmac, randomUUID } from 'node:crypto';
import type { ClientSession } from 'mongoose';
import { AuthSettings } from '../../../../auth/auth-settings';
import { AbuseRepository } from '../../persistence/repositories/abuse.repository';

export const DAY_MS = 86400000;
export function utcDay(now: Date) {
  const id = now.toISOString().slice(0, 10);
  return { id, end: new Date(Date.parse(id) + DAY_MS) };
}
export function emailMonth(now: Date, startDay: number, resetTime = '00:00:00.000') {
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d\.\d{3}$/.test(resetTime))
    throw Error('Invalid UTC email reset time');
  const [hour, minute, seconds] = resetTime.split(':'),
    [second, millis] = seconds.split('.');
  const start = (offset: number) => {
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1));
    date.setUTCDate(
      Math.min(
        startDay,
        new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate(),
      ),
    );
    date.setUTCHours(Number(hour), Number(minute), Number(second), Number(millis));
    return date;
  };
  const offset = now < start(0) ? -1 : 0;
  const stamp = start(offset).toISOString();
  return { id: resetTime === '00:00:00.000' ? stamp.slice(0, 10) : stamp, end: start(offset + 1) };
}
export class SecurityLimit extends HttpException {
  constructor(
    readonly code: string,
    readonly until: Date,
    now: Date,
    scope: string,
  ) {
    super(
      {
        code,
        message:
          'This operation is temporarily limited. Please try again after the indicated wait.',
        details: {
          retryAfterSeconds: Math.max(1, Math.ceil((+until - +now) / 1000)),
          rateLimitScope: scope,
          limitedBy: 'account',
        },
      },
      429,
    );
  }
}
export type SecurityMetric =
  | 'registration_attempts'
  | 'registration_admissions'
  | 'registration_rejections'
  | 'challenge_failed'
  | 'challenge_passed'
  | 'email_reserved'
  | 'email_sent'
  | 'email_failed'
  | 'email_deferred'
  | 'cleanup_removed'
  | 'cleanup_skipped'
  | 'cleanup_eligible'
  | 'cleanup_failed';
@Injectable()
export class AbuseProtection {
  private readonly logger = new Logger('RegistrationSecurity');
  constructor(
    readonly repo: AbuseRepository,
    readonly settings: AuthSettings,
  ) {}
  get enabled() {
    return this.settings.value.security.mode === 'enforce';
  }
  digest(value: string) {
    return createHmac('sha256', this.settings.value.rateKey).update(value).digest('hex');
  }
  logCommitted(event: 'registration_admissions' | 'email_reserved') {
    if (this.enabled)
      this.logger.log(JSON.stringify({ event, day: utcDay(this.repo.clock.now()).id }));
  }
  async count(event: SecurityMetric, session?: ClientSession) {
    if (
      !this.enabled &&
      this.settings.value.security.turnstile.mode === 'off' &&
      this.settings.value.security.cleanup.mode === 'disabled'
    )
      return;
    const now = this.repo.clock.now(),
      day = utcDay(now);
    await this.repo.records.updateOne(
      { _id: 'metrics:' + day.id },
      {
        $inc: { ['counters.' + event]: 1 },
        $setOnInsert: { kind: 'metrics', expiresAt: new Date(+day.end + 90 * DAY_MS) },
      },
      { upsert: true, session },
    );
    if (!session) this.logger.log(JSON.stringify({ event, day: day.id }));
  }
  async prepareAdmission() {
    if (!this.enabled) return;
    const day = utcDay(this.repo.clock.now());
    await this.repo.transaction(async (tx) => {
      await this.initializeAdmission(day, tx);
      await this.repo.records.updateOne(
        { _id: 'metrics:' + day.id },
        {
          $setOnInsert: {
            kind: 'metrics',
            counters: {},
            expiresAt: new Date(+day.end + 90 * DAY_MS),
          },
        },
        { upsert: true, session: tx },
      );
    });
  }
  private async initializeAdmission(day: ReturnType<typeof utcDay>, tx: ClientSession) {
    const key = 'admissions:' + day.id;
    if (await this.repo.records.findOne({ _id: key }, { session: tx })) return;
    // Activation partway through a day must include already-created accounts.
    // Count at the server, once per period; no account records leave MongoDB.
    const existing = await this.repo.connection
      .collection('auth_users')
      .countDocuments({ createdAt: { $gte: new Date(day.id), $lt: day.end } }, { session: tx });
    await this.repo.bucket(key, new Date(+day.end + 90 * DAY_MS), tx, existing);
  }
  async registrationAttempt() {
    if (!this.enabled) return;
    await this.count('registration_attempts');
    const now = this.repo.clock.now(),
      minute = Math.floor(+now / 60000),
      end = new Date((minute + 1) * 60000);
    const admitted = await this.repo.transaction(async (tx) => {
      const key = 'registration-attempt:' + minute;
      await this.repo.bucket(key, new Date(+end + 2 * DAY_MS), tx);
      return (
        (
          await this.repo.records.updateOne(
            { _id: key, total: { $lt: this.settings.value.security.registrationAttempts } },
            { $inc: { total: 1 } },
            { session: tx },
          )
        ).modifiedCount === 1
      );
    });
    if (!admitted) {
      await this.count('registration_rejections');
      throw new SecurityLimit('REGISTRATION_BUSY', end, now, 'registration_admission');
    }
    await this.prepareAdmission();
    const day = utcDay(now),
      used = await this.repo.records.findOne({ _id: 'admissions:' + day.id });
    if ((used?.total ?? 0) >= this.settings.value.security.registrationDaily) {
      await this.count('registration_rejections');
      throw new SecurityLimit('REGISTRATION_CAPACITY', day.end, now, 'registration_admission');
    }
  }
  async admit(session: ClientSession) {
    if (!this.enabled) return;
    const now = this.repo.clock.now(),
      day = utcDay(now),
      key = 'admissions:' + day.id;
    // The counter and account/identity creation commit or abort together.
    await this.initializeAdmission(day, session);
    if (
      !(
        await this.repo.records.updateOne(
          { _id: key, total: { $lt: this.settings.value.security.registrationDaily } },
          { $inc: { total: 1 } },
          { session },
        )
      ).modifiedCount
    )
      throw new SecurityLimit('REGISTRATION_CAPACITY', day.end, now, 'registration_admission');
    await this.count('registration_admissions', session);
  }
  async hash<T>(work: () => Promise<T>): Promise<T> {
    if (!this.enabled) return work();
    const now = this.repo.clock.now(),
      owner = randomUUID();
    const ids = Array.from(
      { length: this.settings.value.security.registrationConcurrency },
      (_, i) => 'registration-hash:' + i,
    );
    const slot = await this.repo.transaction(async (tx) => {
      for (const id of ids)
        await this.repo.records.updateOne(
          { _id: id },
          { $setOnInsert: { kind: 'control', until: new Date(0) } },
          { upsert: true, session: tx },
        );
      return this.repo.records.findOneAndUpdate(
        { _id: { $in: ids }, until: { $lte: now } },
        { $set: { owner, until: new Date(+now + 120000) } },
        { session: tx, returnDocument: 'after' },
      );
    });
    if (!slot) {
      await this.count('registration_rejections');
      throw new SecurityLimit(
        'REGISTRATION_BUSY',
        new Date(+now + 60000),
        now,
        'registration_admission',
      );
    }
    try {
      return await work();
    } finally {
      await this.repo.records.updateOne(
        { _id: slot._id, owner },
        { $set: { until: new Date(0) }, $unset: { owner: '' } },
      );
    }
  }
}
