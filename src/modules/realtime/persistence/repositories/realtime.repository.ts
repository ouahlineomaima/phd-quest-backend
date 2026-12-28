import { HttpException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { OnModuleInit } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection, mongo } from 'mongoose';
import type { ClientSession } from 'mongoose';
import { randomUUID, createHmac } from 'node:crypto';
import { AuthClock, AuthSettings } from '../../../../auth/auth-settings';
import { ensureProductionBoundary } from '../../../../auth/production-boundary';
import { REALTIME_LIMITS as L } from '../../business/services/realtime-settings';
import type {
  EventAudience,
  EventChannel,
  EventInput,
  RealtimeRecord,
  StreamLease,
} from '../interfaces/realtime.interface';
import { replayGap } from '../../api/dtos/event.dto';
interface Admission {
  _id: string;
  kind: 'global' | 'session' | 'rate';
  slot?: number;
  leaseId?: string;
  leaseUntil?: Date;
  expiresAt?: Date;
  count?: number;
}
class BusySlot extends Error {}
export function streamLimited(seconds = 30): never {
  throw new HttpException(
    {
      code: 'EVENT_STREAM_LIMITED',
      message: 'Wait before reconnecting the event stream.',
      details: { retryAfterSeconds: seconds },
    },
    429,
  );
}
@Injectable()
export class RealtimeRepository implements OnModuleInit {
  readonly counters = { batches: 0, headReads: 0 };
  constructor(
    @InjectConnection() readonly connection: Connection,
    readonly settings: AuthSettings,
    private readonly clock: AuthClock,
  ) {}
  private get events() {
    return this.connection.db!.collection<RealtimeRecord>('realtime_events');
  }
  private get channels() {
    return this.connection.db!.collection<EventChannel>('realtime_channels');
  }
  private get admission() {
    return this.connection.db!.collection<Admission>('realtime_admission');
  }
  async onModuleInit() {
    if (!this.settings.value.realtime.enabled) return;
    const config = this.settings.value;
    if (this.connection.name !== config.database)
      throw new Error('Real-time database boundary refused.');
    if (config.mode === 'auth-production') await ensureProductionBoundary(this.connection, config);
    else {
      const marker =
        config.mode === 'auth-test'
          ? await this.connection
              .db!.collection<{ _id: string }>('_test_owner')
              .findOne({ _id: config.testOwner! })
          : await this.connection
              .db!.collection<{ _id: string; application: string; version: number }>(
                '_auth_development',
              )
              .findOne({ _id: 'auth-dev', application: 'phd-quest-auth', version: 1 });
      if (!marker)
        throw new Error('Real-time persistence requires existing authenticated ownership.');
    }
    for (const name of ['realtime_events', 'realtime_channels', 'realtime_admission']) {
      try {
        await this.connection.db!.createCollection(name);
      } catch (error) {
        if (!(error instanceof mongo.MongoServerError) || error.code !== 48) throw error;
      }
    }
    await this.events.createIndex(
      { audience: 1, sequence: 1 },
      { unique: true, name: 'realtime_audience_sequence' },
    );
    await this.events.createIndex(
      { expiresAt: 1 },
      { expireAfterSeconds: 0, name: 'realtime_seven_day_retention' },
    );
    await this.admission.createIndex(
      { expiresAt: 1 },
      { expireAfterSeconds: 0, name: 'realtime_admission_expiry' },
    );
    await this.admission.createIndex(
      { kind: 1, slot: 1, leaseUntil: 1 },
      { name: 'realtime_global_slots' },
    );
    await this.admission.bulkWrite(
      Array.from({ length: this.settings.value.realtime.maxConnections }, (_, slot) => ({
        updateOne: {
          filter: { _id: 'global:' + slot },
          update: { $setOnInsert: { kind: 'global', slot, leaseUntil: new Date(0) } },
          upsert: true,
        },
      })),
    );
  }
  requireEnabled() {
    if (!this.settings.value.realtime.enabled) throw new ServiceUnavailableException();
  }
  async head(audience: EventAudience) {
    this.counters.headReads++;
    const row = await this.channels.findOneAndUpdate(
      { _id: audience.key },
      { $setOnInsert: { epoch: randomUUID(), sequence: 0 } },
      { upsert: true, returnDocument: 'after', maxTimeMS: 5000 },
    );
    if (!row) throw new ServiceUnavailableException();
    return row;
  }
  async append(session: ClientSession, audience: EventAudience, input: EventInput) {
    const channel = await this.channels.findOneAndUpdate(
      { _id: audience.key },
      { $setOnInsert: { epoch: randomUUID() }, $inc: { sequence: 1 } },
      { session, upsert: true, returnDocument: 'after' },
    );
    if (!channel || !Number.isSafeInteger(channel.sequence))
      throw new Error('Event sequence exhausted.');
    const now = this.clock.now();
    const row: RealtimeRecord = {
      ...input,
      _id: randomUUID(),
      schemaVersion: 1,
      audience: audience.key,
      sequence: channel.sequence,
      createdAt: now,
      expiresAt: new Date(+now + L.retentionMs),
    };
    await this.events.insertOne(row, { session });
    return row;
  }
  async batch(audience: EventAudience, epoch: string, after: number) {
    this.counters.batches++;
    // Head precedes the data read: a later commit cannot cause a false empty-gap.
    const channel = await this.channels.findOne(
      { _id: audience.key },
      { maxTimeMS: 5000, readConcern: { level: 'majority' } },
    );
    if (!channel || channel.epoch !== epoch || after > channel.sequence) replayGap();
    const rows = await this.events
      .find(
        { audience: audience.key, sequence: { $gt: after }, expiresAt: { $gt: this.clock.now() } },
        { maxTimeMS: 5000, readConcern: { level: 'majority' } },
      )
      .sort({ sequence: 1 })
      .limit(L.batch)
      .toArray();
    let expected = after + 1;
    for (const row of rows) if (row.sequence !== expected++) replayGap();
    if (!rows.length && channel.sequence > after) replayGap();
    return { rows, head: channel.sequence };
  }
  async rate(scope: 'ip' | 'session', value: string, max: number) {
    const now = +this.clock.now(),
      window = Math.floor(now / 60000);
    const key = createHmac('sha256', this.settings.value.rateKey)
      .update(scope + ':' + value)
      .digest('hex');
    const row = await this.admission.findOneAndUpdate(
      { _id: 'rate:' + key + ':' + window },
      {
        $inc: { count: 1 },
        $setOnInsert: { kind: 'rate', expiresAt: new Date((window + 2) * 60000) },
      },
      { upsert: true, returnDocument: 'after', maxTimeMS: 5000 },
    );
    if (!row || row.count! > max)
      streamLimited(Math.max(1, Math.ceil(((window + 1) * 60000 - now) / 1000)));
  }
  async acquire(sessionId: string): Promise<StreamLease> {
    const now = this.clock.now(),
      until = new Date(+now + L.leaseMs),
      id = randomUUID();
    for (const slot of [0, 1]) {
      try {
        return await this.leaseTransaction(async (session) => {
          const global = await this.admission.findOneAndUpdate(
            {
              kind: 'global',
              slot: { $lt: this.settings.value.realtime.maxConnections },
              leaseUntil: { $lte: now },
            },
            { $set: { leaseId: id, leaseUntil: until } },
            { session, sort: { slot: 1 }, returnDocument: 'after' },
          );
          if (!global) streamLimited();
          await this.admission.findOneAndUpdate(
            { _id: 'session:' + sessionId + ':' + slot, leaseUntil: { $lte: now } },
            { $set: { kind: 'session', leaseId: id, leaseUntil: until, expiresAt: until } },
            { upsert: true, session },
          );
          return { id, globalId: global._id, sessionId, sessionSlot: slot, until };
        });
      } catch (error) {
        if (error instanceof mongo.MongoServerError && error.code === 11000) continue;
        throw error;
      }
    }
    return streamLimited();
  }
  async renew(lease: StreamLease) {
    const now = this.clock.now(),
      until = new Date(+now + L.leaseMs);
    try {
      await this.leaseTransaction(async (session) => {
        for (const [key, sessionSlot] of [
          [lease.globalId, false],
          ['session:' + lease.sessionId + ':' + lease.sessionSlot, true],
        ] as const) {
          const result = await this.admission.updateOne(
            { _id: key, leaseId: lease.id, leaseUntil: { $gt: now } },
            { $set: { leaseUntil: until, ...(sessionSlot ? { expiresAt: until } : {}) } },
            { session },
          );
          if (!result.matchedCount) throw new BusySlot();
        }
      });
      lease.until = until;
      return true;
    } catch (error) {
      if (error instanceof BusySlot) return false;
      throw error;
    }
  }
  async release(lease: StreamLease) {
    const now = this.clock.now();
    await Promise.all([
      this.admission.updateOne(
        { _id: lease.globalId, leaseId: lease.id },
        { $set: { leaseUntil: now } },
        { maxTimeMS: 5000 },
      ),
      this.admission.updateOne(
        { _id: 'session:' + lease.sessionId + ':' + lease.sessionSlot, leaseId: lease.id },
        { $set: { leaseUntil: now, expiresAt: now } },
        { maxTimeMS: 5000 },
      ),
    ]);
  }
  private async leaseTransaction<T>(work: (session: ClientSession) => Promise<T>) {
    const session = await this.connection.startSession();
    try {
      return await session.withTransaction(() => work(session), {
        readConcern: { level: 'snapshot' },
        writeConcern: { w: 'majority' },
        timeoutMS: 5000,
      });
    } finally {
      await session.endSession();
    }
  }
}
