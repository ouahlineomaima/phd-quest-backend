import { Injectable } from '@nestjs/common';
import { randomUUID, createHash } from 'node:crypto';
import type { ClientSession } from 'mongoose';
import { AuthSettings } from '../../../../auth/auth-settings';
import { AbuseRepository } from '../../../auth/persistence/repositories/abuse.repository';
import {
  AbuseProtection,
  DAY_MS,
  emailMonth,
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
    return { now, cfg, day: utcDay(now), month: emailMonth(now, cfg.monthStartDay) };
  }
  private async initialize(tx: ClientSession) {
    const { now, cfg, day, month } = this.periods();
    const activation = await this.repo.records.findOne(
      { _id: 'email-activation' },
      { session: tx },
    );
    if (!activation) {
      if (
        this.settings.value.mode === 'auth-production' &&
        (cfg.initialDay !== day.id || cfg.initialMonth !== month.id)
      )
        throw new EmailDeferred(new Date(+now + 300000));
      await this.repo.records.insertOne(
        { _id: 'email-activation', kind: 'control', createdAt: now },
        { session: tx },
      );
    }
    for (const [id, end, total, normal] of [
      [
        'email-day:' + day.id,
        day.end,
        cfg.initialDay === day.id ? cfg.dayUsed : 0,
        cfg.initialDay === day.id ? cfg.dayNormal : 0,
      ],
      [
        'email-month:' + month.id,
        month.end,
        cfg.initialMonth === month.id ? cfg.monthUsed : 0,
        cfg.initialMonth === month.id ? cfg.monthNormal : 0,
      ],
    ] as const)
      await this.repo.bucket(id, new Date(+end + 90 * DAY_MS), tx, total, normal);
    return { now, cfg, day, month };
  }
  async checkAvailability(priority: Priority = 'auth') {
    if (!this.protection.enabled) return;
    try {
      // Persist a confirmed initial baseline even when it already exhausts a
      // period, so midnight/month rollover can recover without reconfiguration.
      await this.repo.transaction((tx) => this.initialize(tx));
      await this.repo.transaction(async (tx) => {
        const { now, cfg, day, month } = await this.initialize(tx);
        const cooldown = await this.repo.records.findOne(
          { _id: 'email-provider', until: { $gt: now } },
          { session: tx },
        );
        if (cooldown?.until) throw new EmailDeferred(cooldown.until);
        for (const [id, total, normal, end] of [
          ['email-day:' + day.id, cfg.daily, cfg.normalDaily, day.end],
          ['email-month:' + month.id, cfg.monthly, cfg.normalMonthly, month.end],
        ] as const) {
          const bucket = await this.repo.records.findOne({ _id: id }, { session: tx });
          if (
            (bucket?.total ?? 0) >= total ||
            (priority === 'normal' && (bucket?.normal ?? 0) >= normal)
          )
            throw new EmailDeferred(end);
        }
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
        const { now, cfg, day, month } = await this.initialize(tx);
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
          [
            'email-month:' + month.id,
            cfg.monthly,
            cfg.normalMonthly,
            month.end,
            prior?.month === month.id,
          ],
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
              month: month.id,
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
                month: month.id,
              },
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
      const { now, day, month } = this.periods();
      const until =
        error instanceof EmailDeliveryError && error.quota === 'month'
          ? month.end
          : error instanceof EmailDeliveryError && error.quota === 'day'
            ? day.end
            : new Date(
                +now +
                  Math.max(
                    60000,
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
