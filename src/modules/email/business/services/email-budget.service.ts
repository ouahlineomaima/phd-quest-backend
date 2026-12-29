import { Injectable } from '@nestjs/common';
import { randomUUID, createHash } from 'node:crypto';
import type { ClientSession } from 'mongoose';
import { AuthSettings } from '../../../../auth/auth-settings';
import { AbuseRepository } from '../../../auth/persistence/repositories/abuse.repository';
import {
  AbuseProtection,
  DAY_MS,
  SecurityLimit,
  utcDay,
} from '../../../auth/business/services/abuse-protection.service';
import { EmailDeliveryError } from './email-delivery';
import type { AuthEmail, EmailDelivery } from './email-delivery';

export class EmailDeferred extends Error {
  constructor(
    readonly until: Date,
    readonly preserveWindow = false,
  ) {
    super('Email delivery deferred');
  }
}
export const EMAIL_ROLLING_MS = 32 * DAY_MS;
const ROLLING_CONTROL = 'email-rolling-control',
  ROLLING_POLICY = 'rolling-32-v1';
type Priority = 'auth' | 'normal';
@Injectable()
export class EmailBudgetService {
  constructor(
    private readonly repo: AbuseRepository,
    private readonly protection: AbuseProtection,
    private readonly settings: AuthSettings,
  ) {}
  private periods() {
    const now = this.repo.clock.now(),
      cfg = this.settings.value.security.email;
    return { now, cfg, day: utcDay(now) };
  }
  private async migrateRolling(tx: ClientSession) {
    const { now, cfg, day } = this.periods(),
      cutoff = +now - EMAIL_ROLLING_MS;
    if (this.settings.value.mode === 'auth-production' && !cfg.rollingMigrationApproved)
      throw new EmailDeferred(new Date(+now + 300000));
    if (await this.repo.records.findOne({ kind: 'email-rolling' }, { session: tx }))
      throw new EmailDeferred(new Date(+now + 300000)); // Missing marker is recovery, never a fresh allowance.
    const activation = await this.repo.records.findOne(
      { _id: 'email-activation' },
      { session: tx },
    );
    const legacy = await this.repo.records
      .find({ _id: /^email-(?:day|month):/ }, { session: tx })
      .limit(257)
      .toArray();
    if (legacy.length > 256) throw new EmailDeferred(new Date(+now + 300000));
    if (
      !activation &&
      !legacy.length &&
      this.settings.value.mode === 'auth-production' &&
      cfg.initialDay !== day.id
    )
      throw new EmailDeferred(new Date(+now + 300000));
    const counts = (row: { total?: number; normal?: number }) => {
      const total = row.total,
        normal = row.normal ?? total;
      if (
        !Number.isSafeInteger(total) ||
        total! < 0 ||
        !Number.isSafeInteger(normal) ||
        normal! < 0 ||
        normal! > total!
      )
        throw new EmailDeferred(new Date(+now + 300000));
      return { total: total!, normal: normal! };
    };
    const daily: { date: string; start: number; end: number; total: number; normal: number }[] = [];
    const months: { start: number; end: number; total: number; normal: number }[] = [];
    let unknownDaily = 0,
      unknownNormal = 0;
    for (const row of legacy) {
      const c = counts(row);
      if (row._id.startsWith('email-day:')) {
        const date = row._id.slice(10),
          at = Date.parse(date);
        if (
          !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
          !Number.isFinite(at) ||
          new Date(at).toISOString().slice(0, 10) !== date
        ) {
          unknownDaily += c.total;
          unknownNormal += c.normal;
          continue;
        }
        if (at > +now) throw new EmailDeferred(new Date(at));
        daily.push({ date, start: at, end: at + DAY_MS, ...c });
      } else {
        const at = Date.parse(row._id.slice(12)),
          end = row.expiresAt instanceof Date ? +row.expiresAt - 90 * DAY_MS : NaN;
        if (Number.isFinite(at) && at > +now) throw new EmailDeferred(new Date(at));
        if (!Number.isFinite(end) || end > cutoff) months.push({ start: at, end, ...c });
      }
    }
    const covered = daily.filter((d) =>
      months.some(
        (m) =>
          Number.isFinite(m.start) &&
          Number.isFinite(m.end) &&
          m.start <= d.start &&
          m.end >= d.end,
      ),
    );
    const sum = (rows: { total: number; normal: number }[], field: 'total' | 'normal') =>
      rows.reduce((n, r) => n + r[field], 0);
    let carry = Math.max(0, sum(months, 'total') - sum(covered, 'total')) + unknownDaily;
    let normal = Math.max(0, sum(months, 'normal') - sum(covered, 'normal')) + unknownNormal;
    const offsetStillRelevant = !activation?.createdAt || +activation.createdAt > cutoff;
    if (offsetStillRelevant) {
      const seeded = daily.some(
        (d) => d.date === cfg.initialDay && d.total >= cfg.dayUsed && d.normal >= cfg.dayNormal,
      );
      carry = Math.max(carry, cfg.monthUsed - (seeded ? cfg.dayUsed : 0));
      normal = Math.max(normal, cfg.monthNormal - (seeded ? cfg.dayNormal : 0));
    }
    if (activation && !legacy.length) {
      carry = Math.max(carry, cfg.monthly);
      normal = Math.max(normal, cfg.normalMonthly);
    }
    carry = Math.max(carry, normal);
    if (!Number.isSafeInteger(carry) || !Number.isSafeInteger(normal))
      throw new EmailDeferred(new Date(+now + 300000));
    for (const d of daily) {
      if (d.end + EMAIL_ROLLING_MS <= +now || !d.total) continue;
      await this.repo.records.insertOne(
        {
          _id: 'email-roll:legacy-day:' + d.date,
          kind: 'email-rolling',
          total: d.total,
          normal: d.normal,
          createdAt: now,
          until: new Date(d.end + EMAIL_ROLLING_MS),
          expiresAt: new Date(d.end + EMAIL_ROLLING_MS + 7 * DAY_MS),
        },
        { session: tx },
      );
    }
    if (!activation && !legacy.length) {
      const dailyTotal = cfg.initialDay === day.id ? cfg.dayUsed : 0,
        dailyNormal = cfg.initialDay === day.id ? cfg.dayNormal : 0;
      await this.repo.bucket(
        'email-day:' + day.id,
        new Date(+day.end + 90 * DAY_MS),
        tx,
        dailyTotal,
        dailyNormal,
      );
      if (dailyTotal)
        await this.repo.records.insertOne(
          {
            _id: 'email-roll:legacy-day:' + day.id,
            kind: 'email-rolling',
            total: dailyTotal,
            normal: dailyNormal,
            createdAt: now,
            until: new Date(+day.end + EMAIL_ROLLING_MS),
            expiresAt: new Date(+day.end + EMAIL_ROLLING_MS + 7 * DAY_MS),
          },
          { session: tx },
        );
      carry = Math.max(0, carry - dailyTotal);
      normal = Math.max(0, normal - dailyNormal);
      carry = Math.max(carry, normal);
    }
    if (carry)
      await this.repo.records.insertOne(
        {
          _id: 'email-roll:legacy-carry',
          kind: 'email-rolling',
          total: carry,
          normal,
          createdAt: now,
          until: new Date(+now + EMAIL_ROLLING_MS),
          expiresAt: new Date(+now + EMAIL_ROLLING_MS + 7 * DAY_MS),
        },
        { session: tx },
      );
    if (!activation)
      await this.repo.records.insertOne(
        { _id: 'email-activation', kind: 'control', createdAt: now },
        { session: tx },
      );
    await this.repo.records.insertOne(
      {
        _id: ROLLING_CONTROL,
        kind: 'control',
        payload: ROLLING_POLICY,
        createdAt: now,
        cursorAt: now,
        counters: { revision: 0 },
      },
      { session: tx },
    );
  }
  private async initialize(tx: ClientSession) {
    const { now, cfg, day } = this.periods();
    let control = await this.repo.records.findOne({ _id: ROLLING_CONTROL }, { session: tx });
    if (!control) {
      await this.migrateRolling(tx);
      control = await this.repo.records.findOne({ _id: ROLLING_CONTROL }, { session: tx });
    }
    if (control?.payload !== ROLLING_POLICY) throw new EmailDeferred(new Date(+now + 300000));
    if (control.cursorAt && control.cursorAt > now) throw new EmailDeferred(control.cursorAt);
    // One shared write fence serializes reservations before the indexed rolling sum.
    await this.repo.records.updateOne(
      { _id: ROLLING_CONTROL },
      { $inc: { 'counters.revision': 1 }, $max: { cursorAt: now } },
      { session: tx },
    );
    await this.repo.bucket('email-day:' + day.id, new Date(+day.end + 90 * DAY_MS), tx);
    return { now, cfg, day };
  }
  private async rolling(tx: ClientSession, now: Date) {
    const rows = await this.repo.records
      .aggregate<{ total: number; normal: number; until: Date; normalUntil: Date }>(
        [
          { $match: { kind: 'email-rolling', until: { $gt: now } } },
          {
            $group: {
              _id: null,
              total: { $sum: '$total' },
              normal: { $sum: '$normal' },
              until: { $min: '$until' },
              normalUntil: {
                $min: {
                  $cond: [{ $gt: ['$normal', 0] }, '$until', new Date('9999-12-31T23:59:59.999Z')],
                },
              },
            },
          },
        ],
        { session: tx },
      )
      .toArray();
    return (
      rows[0] ?? {
        total: 0,
        normal: 0,
        until: new Date(+now + EMAIL_ROLLING_MS),
        normalUntil: new Date(+now + EMAIL_ROLLING_MS),
      }
    );
  }
  private async rollingCapacity(tx: ClientSession, priority: Priority, now: Date) {
    const cfg = this.settings.value.security.email,
      usage = await this.rolling(tx, now);
    if (
      usage.total >= cfg.monthly ||
      (priority === 'normal' && usage.normal >= cfg.normalMonthly)
    ) {
      const limits = [
        ...(usage.total >= cfg.monthly ? [+usage.until] : []),
        ...(priority === 'normal' && usage.normal >= cfg.normalMonthly
          ? [Math.min(+usage.normalUntil, +now + EMAIL_ROLLING_MS)]
          : []),
      ];
      throw new EmailDeferred(new Date(Math.max(...limits)));
    }
  }
  async checkAvailability(priority: Priority = 'auth') {
    if (!this.protection.enabled) return;
    try {
      // Persist a confirmed initial baseline even when it already exhausts a
      // period, so UTC midnight/rolling expiry can recover without reseeding.
      await this.repo.transaction((tx) => this.initialize(tx));
      await this.repo.transaction(async (tx) => {
        const { now, cfg, day } = await this.initialize(tx);
        const cooldown = await this.repo.records.findOne(
          { _id: 'email-provider', until: { $gt: now } },
          { session: tx },
        );
        if (cooldown?.until) throw new EmailDeferred(cooldown.until);
        for (const [id, total, normal, end] of [
          ['email-day:' + day.id, cfg.daily, cfg.normalDaily, day.end],
        ] as const) {
          const bucket = await this.repo.records.findOne({ _id: id }, { session: tx });
          if (
            (bucket?.total ?? 0) >= total ||
            (priority === 'normal' && (bucket?.normal ?? 0) >= normal)
          )
            throw new EmailDeferred(end);
        }
        await this.rollingCapacity(tx, priority, now);
      });
    } catch (error) {
      if (!(error instanceof EmailDeferred)) throw error;
      throw new SecurityLimit(
        'EMAIL_TEMPORARILY_UNAVAILABLE',
        error.until,
        this.repo.clock.now(),
        'email',
      );
    }
  }
  async send(
    delivery: EmailDelivery,
    message: AuthEmail,
    options: { idempotencyKey: string; priority?: Priority },
  ) {
    if (!this.protection.enabled) return delivery.send(message, options);
    await this.repo.transaction((tx) => this.initialize(tx));
    const priority = options.priority ?? 'normal',
      owner = randomUUID();
    const id = 'email:' + this.protection.digest(options.idempotencyKey);
    const payload = createHash('sha256').update(JSON.stringify(message)).digest('hex');
    let reservation: { cached: boolean; providerId?: string };
    try {
      reservation = await this.repo.transaction(async (tx) => {
        const { now, cfg, day } = await this.initialize(tx);
        const prior = await this.repo.records.findOne({ _id: id }, { session: tx });
        if (prior && (prior.payload !== payload || prior.priority !== priority))
          throw new EmailDeliveryError(409, false);
        if (prior?.state === 'sent') return { cached: true, providerId: prior.providerId };
        // A crashed sender may have reached the provider. Never blindly resend it.
        if (prior && prior.state !== 'retry') {
          if (prior.state === 'reserved' && prior.leaseUntil && prior.leaseUntil > now)
            throw new EmailDeferred(prior.leaseUntil, true);
          throw new EmailDeliveryError(0, false);
        }
        // Only confirmed HTTP429 non-acceptance can enter retry state. It may
        // safely wait across quota periods; uncertain sends never enter it.
        const cooldown = await this.repo.records.findOne(
          { _id: 'email-provider', until: { $gt: now } },
          { session: tx },
        );
        if (cooldown?.until) throw new EmailDeferred(cooldown.until);
        // An idempotent replay shares its reservation. A new quota period reserves
        // capacity there too; old conservative consumption is never refunded.
        let newCharge = false;
        for (const [key, limit, normalLimit, end, charged] of [
          ['email-day:' + day.id, cfg.daily, cfg.normalDaily, day.end, prior?.day === day.id],
        ] as const) {
          if (charged) continue;
          newCharge = true;
          const result = await this.repo.records.updateOne(
            {
              _id: key,
              total: { $lt: limit },
              ...(priority === 'normal' ? { normal: { $lt: normalLimit } } : {}),
            },
            { $inc: { total: 1, ...(priority === 'normal' ? { normal: 1 } : {}) } },
            { session: tx },
          );
          if (!result.modifiedCount) throw new EmailDeferred(end);
        }
        const debitId = 'email-roll:reservation:' + id;
        const charged = await this.repo.records.findOne(
          { _id: debitId, until: { $gt: now } },
          { session: tx },
        );
        if (!charged) {
          await this.rollingCapacity(tx, priority, now);
          newCharge = true;
        }
        // Known-rejected retries share one debit but extend its coverage to this attempt.
        await this.repo.records.updateOne(
          { _id: debitId },
          {
            $set: { kind: 'email-rolling', total: 1, normal: priority === 'normal' ? 1 : 0 },
            $max: {
              until: new Date(+now + EMAIL_ROLLING_MS),
              expiresAt: new Date(+now + EMAIL_ROLLING_MS + 7 * DAY_MS),
            },
            $setOnInsert: { createdAt: now },
          },
          { upsert: true, session: tx },
        );
        // Five fixed-second slots cap adjacent-second bursts at the provider's
        // ten requests/second ceiling, shared by all application instances.
        const pace = 'email-api:' + Math.floor(+now / 1000);
        await this.repo.bucket(pace, new Date(+now + 2 * DAY_MS), tx);
        if (
          !(
            await this.repo.records.updateOne(
              { _id: pace, total: { $lt: 5 } },
              { $inc: { total: 1 } },
              { session: tx },
            )
          ).modifiedCount
        )
          throw new EmailDeferred(new Date(Math.floor(+now / 1000) * 1000 + 2000));
        if (!prior)
          await this.repo.records.insertOne(
            {
              _id: id,
              kind: 'email',
              createdAt: now,
              expiresAt: new Date(+now + 35 * DAY_MS),
              payload,
              priority,
              day: day.id,
              state: 'reserved',
              owner,
              leaseUntil: new Date(+now + 30000),
            },
            { session: tx },
          );
        else
          await this.repo.records.updateOne(
            { _id: id, state: 'retry' },
            {
              $set: {
                state: 'reserved',
                owner,
                leaseUntil: new Date(+now + 30000),
                day: day.id,
              },
              $max: { expiresAt: new Date(+now + 35 * DAY_MS) },
            },
            { session: tx },
          );
        if (newCharge) await this.protection.count('email_reserved', tx);
        return { cached: false };
      });
    } catch (error) {
      if (error instanceof EmailDeferred) await this.protection.count('email_deferred');
      throw error;
    }
    if (reservation.cached) return { providerId: reservation.providerId };
    this.protection.logCommitted('email_reserved');
    try {
      const result = await delivery.send(message, options);
      await this.repo.records.updateOne(
        { _id: id, owner, state: 'reserved' },
        {
          $set: { state: 'sent', ...(result?.providerId ? { providerId: result.providerId } : {}) },
        },
      );
      await this.protection.count('email_sent');
      return result;
    } catch (error) {
      // A confirmed HTTP429 did not accept a send. Network/5xx/unknown outcomes
      // remain charged and require explicit reconciliation, not automatic replay.
      const confirmedLimit = error instanceof EmailDeliveryError && error.status === 429;
      await this.repo.records.updateOne(
        { _id: id, owner, state: 'reserved' },
        { $set: { state: confirmedLimit ? 'retry' : 'uncertain' } },
      );
      const { now, day } = this.periods();
      const until =
        error instanceof EmailDeliveryError && error.quota === 'day'
          ? new Date(Math.max(+day.end, +now + error.retryAfterSeconds * 1000))
          : new Date(
              +now +
                Math.max(
                  error instanceof EmailDeliveryError && error.quota === 'month' ? 3600000 : 60000,
                  error instanceof EmailDeliveryError ? error.retryAfterSeconds * 1000 : 60000,
                ),
            );
      await this.repo.records.updateOne(
        { _id: 'email-provider' },
        { $max: { until }, $setOnInsert: { kind: 'control' } },
        { upsert: true },
      );
      await this.protection.count('email_failed');
      if (confirmedLimit) throw new EmailDeferred(until);
      throw new EmailDeliveryError(error instanceof EmailDeliveryError ? error.status : 0, false);
    }
  }
}
export class BudgetedEmail implements EmailDelivery {
  constructor(
    private readonly delivery: EmailDelivery,
    private readonly budget: EmailBudgetService,
  ) {}
  send(message: AuthEmail, options?: { idempotencyKey: string; priority?: Priority }) {
    return this.budget.send(
      this.delivery,
      message,
      options ?? { idempotencyKey: 'unclassified-' + randomUUID(), priority: 'normal' },
    );
  }
}
