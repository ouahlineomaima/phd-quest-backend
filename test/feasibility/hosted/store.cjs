/* Hosted synthetic counterpart of the accepted local event/lease prototype. */
const { MongoClient, BSON } = require('mongoose').mongo;
const { randomUUID } = require('node:crypto');
const { EventEmitter } = require('node:events');
const { check, profile, LIMITS } = require('./config.cjs');
class Store {
  constructor(config) {
    this.config = config;
    this.bus = new EventEmitter();
    this.stopped = false;
    this.metrics = {
      commands: {},
      retries: 0,
      signals: 0,
      polls: 0,
      deliveries: 0,
      createdConnections: 0,
      checkedOut: 0,
      peakCheckedOut: 0,
      checkoutFailures: 0,
      latenciesMs: [],
      errors: [],
    };
    this.window = [];
    this.allocations = new WeakMap();
    this.client = new MongoClient(config.uri, {
      maxPoolSize: 5,
      minPoolSize: 0,
      maxConnecting: 1,
      maxIdleTimeMS: 30000,
      serverSelectionTimeoutMS: 5000,
      monitorCommands: true,
    });
    this.client.on('commandStarted', (event) => {
      this.metrics.commands[event.commandName] =
        (this.metrics.commands[event.commandName] ?? 0) + 1;
      const now = Date.now();
      this.window = this.window.filter((t) => t > now - 5000);
      this.window.push(now);
      if (this.window.length > 100) {
        this.stopped = true;
        this.metrics.stopReason = 'COMMAND_RATE_CEILING';
      }
    });
    this.client.on('connectionCreated', () => this.metrics.createdConnections++);
    this.client.on('connectionCheckedOut', () => {
      this.metrics.checkedOut++;
      this.metrics.peakCheckedOut = Math.max(this.metrics.peakCheckedOut, this.metrics.checkedOut);
    });
    this.client.on('connectionCheckedIn', () => this.metrics.checkedOut--);
    this.client.on('connectionCheckOutFailed', () => this.metrics.checkoutFailures++);
  }
  safeError(error, stage) {
    return {
      stage,
      name: error?.name ?? 'Error',
      code: typeof error?.code === 'number' ? error.code : null,
    };
  }
  async open() {
    await this.client.connect();
    this.db = this.client.db(this.config.database);
    const owner = await this.db.collection('_experiment_owner').findOne({ _id: 'feature-6.1-b' });
    check(owner?.runId === profile.runId, 'OWNER_MARKER_MISMATCH');
    for (const name of ['f6_state', 'f6_events', 'f6_entities', 'f6_due', 'f6_receipts']) {
      try {
        await this.db.createCollection(name);
      } catch (error) {
        if (error.code !== 48) throw error;
      }
      this[name] = this.db.collection(name);
    }
    await this.f6_events.createIndex({ audience: 1, seq: 1 }, { unique: true });
    await this.f6_due.createIndex({ state: 1, dueAt: 1, leaseUntil: 1 });
    const now = new Date();
    await this.f6_state.updateOne(
      { _id: 'limits' },
      {
        $setOnInsert: {
          runId: profile.runId,
          startedAt: now,
          expiresAt: new Date(+now + LIMITS.lifetimeMs),
          requests: 0,
          bytesReserved: 0,
          eventsReserved: 0,
        },
      },
      { upsert: true },
    );
    for (const audience of ['a', 'b', 'c', 'd'])
      await this.f6_state.updateOne(
        { _id: 'sequence:' + audience },
        { $setOnInsert: { seq: 0 } },
        { upsert: true },
      );
    for (const slot of [0, 1])
      await this.f6_state.updateOne(
        { _id: 'slot:' + slot },
        { $setOnInsert: { leaseUntil: new Date(0), lease: null } },
        { upsert: true },
      );
    this.limits = await this.f6_state.findOne({ _id: 'limits' });
    check(this.limits.runId === profile.runId, 'BUDGET_IDENTITY_MISMATCH');
    this.stopped = Boolean(this.limits.halted);
    this.baseline = await this.storage();
  }
  available() {
    return !this.stopped && Date.now() < +this.limits.expiresAt;
  }
  async halt(reason) {
    this.stopped = true;
    try {
      await this.f6_state.updateOne(
        { _id: 'limits' },
        { $set: { halted: true, haltReason: reason } },
      );
    } catch {
      /* Remain stopped locally; reconcile before restarting. */
    }
  }
  async admit(diagnostic = false) {
    check(diagnostic || this.available(), 'EXPERIMENT_STOPPED');
    return Boolean(
      await this.f6_state.findOneAndUpdate(
        {
          _id: 'limits',
          requests: { $lt: LIMITS.requests },
          ...(diagnostic ? {} : { expiresAt: { $gt: new Date() } }),
        },
        { $inc: { requests: 1 } },
        { returnDocument: 'after' },
      ),
    );
  }
  async reserve(bytes, duration) {
    const budget = await this.f6_state.findOneAndUpdate(
      {
        _id: 'limits',
        bytesReserved: { $lte: LIMITS.bytes - bytes },
        expiresAt: { $gt: new Date() },
      },
      { $inc: { bytesReserved: bytes } },
      { returnDocument: 'after' },
    );
    if (!budget) return null;
    const lease = randomUUID(),
      now = new Date();
    for (const slot of [0, 1]) {
      const row = await this.f6_state.findOneAndUpdate(
        { _id: 'slot:' + slot, leaseUntil: { $lte: now } },
        { $set: { lease, leaseUntil: new Date(+now + duration + 15000) } },
        { returnDocument: 'after' },
      );
      if (row) return { slot, lease };
    }
    return null;
  }
  async release(slot) {
    await this.f6_state.updateOne(
      { _id: 'slot:' + slot.slot, lease: slot.lease },
      { $set: { leaseUntil: new Date(0), lease: null } },
    );
  }
  async reserveEvents(count) {
    check(Number.isInteger(count) && count > 0 && count <= 170, 'EVENT_ALLOCATION_INVALID');
    const budget = await this.f6_state.findOneAndUpdate(
      {
        _id: 'limits',
        eventsReserved: { $lte: LIMITS.events - count },
        expiresAt: { $gt: new Date() },
      },
      { $inc: { eventsReserved: count } },
      { returnDocument: 'after' },
    );
    check(budget, 'EVENT_CEILING');
    const allocation = {};
    this.allocations.set(allocation, count);
    return allocation;
  }
  async event(audience, id, { abort = false, signal = true, allocation } = {}) {
    check(this.available(), 'EXPERIMENT_STOPPED');
    check(['a', 'b', 'c', 'd'].includes(audience), 'AUDIENCE_INVALID');
    const remaining = this.allocations.get(allocation) ?? 0;
    check(remaining > 0, 'EVENT_ALLOCATION_REQUIRED');
    this.allocations.set(allocation, remaining - 1);
    const session = this.client.startSession(),
      began = performance.now();
    let attempts = 0;
    try {
      const event = await session.withTransaction(
        async () => {
          if (attempts++) this.metrics.retries++;
          check(this.available(), 'EXPERIMENT_STOPPED');
          const sequence = await this.f6_state.findOneAndUpdate(
            { _id: 'sequence:' + audience },
            { $inc: { seq: 1 } },
            { session, returnDocument: 'after' },
          );
          await this.f6_entities.insertOne(
            { _id: id, audience, version: sequence.seq },
            { session },
          );
          const row = {
            _id: id,
            audience,
            seq: sequence.seq,
            type: 'synthetic.changed',
            createdAt: new Date(),
            runId: profile.runId,
          };
          await this.f6_events.insertOne(row, { session });
          if (abort) throw Error('INTENTIONAL_ABORT');
          return row;
        },
        { timeoutMS: 5000, maxCommitTimeMS: 4000 },
      );
      if (signal) {
        this.metrics.signals++;
        this.bus.emit('committed');
      }
      return event;
    } finally {
      this.metrics.latenciesMs.push(Math.round(performance.now() - began));
      await session.endSession();
    }
  }
  async readEvents(audience, cursor) {
    this.metrics.polls++;
    return this.f6_events
      .find({ audience, seq: { $gt: cursor } })
      .sort({ seq: 1 })
      .limit(25)
      .toArray();
  }
  async validCursor(audience, seq) {
    const row = await this.f6_state.findOne({ _id: 'sequence:' + audience });
    if (!row || seq > row.seq) return false;
    const first = await this.f6_events.find({ audience }).sort({ seq: 1 }).limit(1).next();
    return !first || seq === 0 || seq >= first.seq - 1;
  }
  async beginScenario(name) {
    try {
      await this.f6_state.insertOne({
        _id: 'scenario:' + name,
        status: 'running',
        startedAt: new Date(),
      });
      return true;
    } catch (error) {
      if (error.code === 11000) return false;
      throw error;
    }
  }
  async finishScenario(name, result, error) {
    await this.f6_state.updateOne(
      { _id: 'scenario:' + name },
      {
        $set: {
          status: error ? 'stopped' : 'complete',
          result: result ?? null,
          error: error ? this.safeError(error, name) : null,
          finishedAt: new Date(),
        },
      },
    );
  }
  async schedule() {
    const now = Date.now();
    for (const [id, version] of [
      ['due-live-target', 1],
      ['due-obsolete-target', 2],
    ])
      await this.f6_entities.updateOne(
        { _id: id },
        { $setOnInsert: { version } },
        { upsert: true },
      );
    for (const [id, target] of [
      ['overdue', 'due-live-target'],
      ['obsolete', 'due-obsolete-target'],
    ])
      await this.f6_due.updateOne(
        { _id: id },
        {
          $setOnInsert: {
            state: 'pending',
            dueAt: new Date(now + 18 * 60000),
            target,
            version: 1,
            runId: profile.runId,
          },
        },
        { upsert: true },
      );
    return { dueAt: new Date(now + 18 * 60000).toISOString() };
  }
  async due() {
    if (!this.available()) return;
    const now = new Date(),
      lease = randomUUID();
    const job = await this.f6_due.findOneAndUpdate(
      {
        dueAt: { $lte: now },
        $or: [{ state: 'pending' }, { state: 'processing', leaseUntil: { $lte: now } }],
      },
      { $set: { state: 'processing', lease, leaseUntil: new Date(+now + 30000) } },
      { sort: { dueAt: 1, _id: 1 }, returnDocument: 'after' },
    );
    if (!job) return;
    const session = this.client.startSession();
    try {
      await session.withTransaction(
        async () => {
          const owned = await this.f6_due.findOne(
            { _id: job._id, state: 'processing', lease },
            { session },
          );
          if (!owned) return;
          const target = await this.f6_entities.findOne({ _id: job.target }, { session });
          if (target?.version !== job.version) {
            await this.f6_due.updateOne(
              { _id: job._id, lease },
              { $set: { state: 'obsolete' } },
              { session },
            );
            return;
          }
          await this.f6_receipts.updateOne(
            { _id: job._id },
            { $setOnInsert: { createdAt: new Date(), runId: profile.runId } },
            { upsert: true, session },
          );
          await this.f6_due.updateOne(
            { _id: job._id, lease },
            { $set: { state: 'done', completedAt: new Date() } },
            { session },
          );
        },
        { timeoutMS: 5000, maxCommitTimeMS: 4000 },
      );
    } finally {
      await session.endSession();
    }
  }
  async storage() {
    try {
      const [db, events] = await Promise.all([
        this.db.command({ dbStats: 1, scale: 1 }),
        this.db.command({ collStats: 'f6_events', scale: 1 }),
      ]);
      return {
        status: 'MEASURED',
        dataBytes: db.dataSize,
        allocatedBytes: db.storageSize,
        indexBytes: db.indexSize,
        eventCount: events.count,
        eventLogicalBytes: events.size,
        eventAllocatedBytes: events.storageSize,
        eventIndexBytes: events.totalIndexSize,
        averageEventBsonBytes: events.avgObjSize ?? 0,
      };
    } catch (error) {
      return { status: 'UNVERIFIED', ...this.safeError(error, 'storage') };
    }
  }
  async snapshot() {
    const [limits, scenarios, due, receipts, storage] = await Promise.all([
      this.f6_state.findOne({ _id: 'limits' }),
      this.f6_state
        .find({ _id: /^scenario:/ })
        .limit(8)
        .toArray(),
      this.f6_due
        .find({}, { projection: { _id: 1, state: 1, dueAt: 1, completedAt: 1 } })
        .limit(5)
        .toArray(),
      this.f6_receipts.countDocuments(),
      this.storage(),
    ]);
    return {
      limits,
      scenarios,
      due,
      receipts,
      storage,
      baseline: this.baseline,
      metrics: { ...this.metrics, latenciesMs: this.metrics.latenciesMs.slice(-200) },
      poolNote: 'maxPoolSize=5 per server; CMAP counts exclude SDAM monitoring sockets',
      averageSmallEventBsonBytes: BSON.calculateObjectSize({
        _id: 'sample',
        audience: 'a',
        seq: 1,
        type: 'synthetic.changed',
        createdAt: new Date(),
        runId: profile.runId,
      }),
    };
  }
  async close() {
    await this.client.close();
  }
}
module.exports = { Store };
