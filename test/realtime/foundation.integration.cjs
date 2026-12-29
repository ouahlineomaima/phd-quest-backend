const test = require('node:test'),
  assert = require('node:assert/strict');
const { Types } = require('mongoose');
const { coreHarness } = require('../research-isolation/helpers.cjs');
const { createAuthApplication } = require('../../dist-auth/auth/auth-application');
const { verifyOwnedDatabase } = require('../safety/owned-database.cjs');
const { eventAudience, cursor } = require('../../dist-auth/modules/realtime/api/dtos/event.dto');
const {
  RealtimeRepository,
} = require('../../dist-auth/modules/realtime/persistence/repositories/realtime.repository');
const {
  RealtimePublisher,
} = require('../../dist-auth/modules/realtime/business/services/realtime-publisher');
const {
  RealtimeSignals,
} = require('../../dist-auth/modules/realtime/business/services/realtime-signals');
const {
  RealtimeDispatcher,
} = require('../../dist-auth/modules/realtime/business/services/realtime-dispatcher');
const {
  RealtimeGateway,
} = require('../../dist-auth/modules/realtime/business/services/realtime-gateway');
const { AuthSettings } = require('../../dist-auth/auth/auth-settings');
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check, timeout = 5000) {
  const end = Date.now() + timeout;
  while (!(await check())) {
    if (Date.now() > end) assert.fail('Bounded condition timed out');
    await wait(25);
  }
}

test(
  'authenticated real-time foundation on freshly owned synthetic databases',
  { timeout: 120000 },
  async (t) => {
    const h = await coreHarness(false, undefined, {
      REALTIME_ENABLED: 'true',
      REALTIME_MAX_CONNECTIONS: '4',
      REALTIME_SESSION_ATTEMPTS: '60',
      REALTIME_IP_ATTEMPTS: '300',
    });
    let reboot;
    t.after(async () => {
      if (reboot) await reboot.close();
      await h.close();
    });
    const a = await h.actor('rt-a@example.test'),
      b = await h.actor('rt-b@example.test');
    let repo = h.app.get(RealtimeRepository),
      publisher = h.app.get(RealtimePublisher),
      signals = h.app.get(RealtimeSignals),
      dispatcher = h.app.get(RealtimeDispatcher),
      gateway = h.app.get(RealtimeGateway);
    let base = h.base;
    const connections = new Set();
    t.after(() => {
      for (const stream of connections) stream.abort();
    });
    const open = async (actor, last, headers = {}) => {
      const abort = new globalThis.AbortController();
      const r = await fetch(base + '/api/events/stream', {
        headers: {
          Cookie: actor ? [...actor.client.jar].map(([k, v]) => k + '=' + v).join('; ') : '',
          Origin: h.env.AUTH_PUBLIC_ORIGIN,
          ...(last ? { 'Last-Event-ID': last } : {}),
          ...headers,
        },
        signal: abort.signal,
      });
      if (r.status !== 200)
        return {
          status: r.status,
          body: await r.json(),
          headers: r.headers,
          abort: () => abort.abort(),
        };
      const reader = r.body.getReader();
      let pending = '';
      const stream = {
        status: r.status,
        headers: r.headers,
        abort: () => {
          abort.abort();
          connections.delete(stream);
        },
        async frame() {
          for (;;) {
            const i = pending.indexOf('\n\n');
            if (i >= 0) {
              const raw = pending.slice(0, i);
              pending = pending.slice(i + 2);
              return {
                raw,
                id: /^id: (.+)$/m.exec(raw)?.[1],
                type: /^event: (.+)$/m.exec(raw)?.[1],
                data: JSON.parse(/^data: (.+)$/m.exec(raw)?.[1] ?? 'null'),
              };
            }
            const chunk = await reader.read();
            if (chunk.done) return null;
            pending += Buffer.from(chunk.value).toString();
          }
        },
      };
      connections.add(stream);
      return stream;
    };
    const zero = async () =>
      until(() => gateway.diagnostics().connections === 0 && gateway.diagnostics().releasing === 0);
    const input = (id, version = 1) => ({
      type: 'sync.invalidated',
      aggregate: { type: 'goals', id, version },
      payload: { reason: 'updated' },
    });
    const publish = (context = a.context, count = 1) =>
      h.writer.run(context, ['GOAL_UPDATE'], async (tx) => {
        for (let i = 0; i < count; i++)
          await publisher.publish(tx, context, input('stable-' + i, i));
      });
    const events = () => h.connection.db.collection('realtime_events');
    const audience = eventAudience(a.context);
    await t.test(
      'atomic mutation/event commit and rollback, immutable envelope, post-commit dispatch',
      async () => {
        const goals = h.get('modules/goals/business/services/goals.service', 'GoalsService');
        const goal = await goals.create(
          { title: 'Synthetic atomic goal', type: 'research' },
          undefined,
          a.context,
        );
        assert.equal(
          await events().countDocuments(),
          0,
          'Existing features do not publish implicitly',
        );
        const notices = [];
        const unlisten = signals.listen((key) => notices.push(key));
        await h.writer.run(a.context, ['GOAL_UPDATE'], async (tx) => {
          await h.connection.db
            .collection('goals')
            .updateOne(
              { _id: new Types.ObjectId(goal.id) },
              { $set: { title: 'Committed' } },
              { session: tx },
            );
          await publisher.publish(tx, a.context, input(goal.id));
          assert.equal(notices.length, 0);
        });
        assert.deepEqual(notices, [audience.key]);
        await assert.rejects(
          h.writer.run(a.context, ['GOAL_UPDATE'], async (tx) => {
            await h.connection.db
              .collection('goals')
              .updateOne(
                { _id: new Types.ObjectId(goal.id) },
                { $set: { title: 'Rolled back' } },
                { session: tx },
              );
            await publisher.publish(tx, a.context, input(goal.id, 2));
            throw Error('INTENTIONAL_ABORT');
          }),
          /INTENTIONAL_ABORT/,
        );
        assert.equal(
          (await h.connection.db.collection('goals').findOne({ _id: new Types.ObjectId(goal.id) }))
            .title,
          'Committed',
        );
        assert.equal(await events().countDocuments(), 1);
        assert.equal((await repo.head(audience)).sequence, 1);
        assert.equal(notices.length, 1);
        unlisten();
      },
    );
    await t.test('concurrent audience sequences and independent workspace isolation', async () => {
      await Promise.all(Array.from({ length: 6 }, () => publish()));
      await publish(b.context, 2);
      const rows = await events().find({ audience: audience.key }).sort({ sequence: 1 }).toArray();
      assert.deepEqual(
        rows.map((r) => r.sequence),
        [1, 2, 3, 4, 5, 6, 7],
      );
      assert.equal(new Set(rows.map((r) => r._id)).size, 7);
      assert.ok(rows.every((r) => +r.expiresAt - +r.createdAt === 7 * 86400000));
      assert.equal((await repo.head(eventAudience(b.context))).sequence, 2);
    });
    await t.test(
      'shared recovery after a missed signal, bounded batches and no-subscriber polling stop',
      async () => {
        const channel = await repo.head(audience),
          recipients = Array.from({ length: 4 }, () => []),
          removers = [];
        for (const values of recipients)
          removers.push(
            dispatcher.subscribe({
              audience,
              epoch: channel.epoch,
              cursor: channel.sequence,
              event: (r) => {
                values.push(r.sequence);
                return true;
              },
              reset: (code) => {
                throw Error(code);
              },
            }),
          );
        await until(() => dispatcher.diagnostics().concurrentReads === 0);
        const start = repo.counters.batches;
        const wake = signals.wake;
        signals.wake = () => {};
        try {
          await publish(a.context, 60);
        } finally {
          signals.wake = wake;
        }
        await until(() => recipients.every((r) => r.length === 60), 6000);
        assert.ok(
          repo.counters.batches - start <= 6,
          'Shared batches do not multiply by recipient count',
        );
        assert.ok(dispatcher.diagnostics().peakConcurrentReads <= 2);
        assert.equal(dispatcher.diagnostics().audiences, 1);
        removers.forEach((remove) => remove());
        assert.equal(dispatcher.diagnostics().polling, false);
        const end = repo.counters.batches;
        await wait(2100);
        assert.equal(repo.counters.batches, end);
      },
    );
    await t.test(
      'real cookie authentication, safe DTO replay and at-least-once duplicate delivery',
      async () => {
        assert.equal((await open(null)).status, 401);
        assert.equal(
          (await open(a, undefined, { Origin: 'https://untrusted.example' })).status,
          403,
        );
        const channel = await repo.head(audience),
          start = cursor(audience, channel, 0);
        const one = await open(a, start);
        assert.equal(one.status, 200);
        assert.match(one.headers.get('cache-control'), /no-store/);
        assert.equal((await one.frame()).type, 'ready');
        const first = await one.frame();
        assert.equal(first.data.sequence, 1);
        assert.equal(first.data.audience, undefined);
        assert.equal(first.data._id, undefined);
        one.abort();
        await zero();
        const again = await open(a, start);
        await again.frame();
        const duplicate = await again.frame();
        assert.equal(duplicate.data.eventId, first.data.eventId);
        again.abort();
        await zero();
        assert.equal((await open(b, start)).status, 403);
        assert.equal((await open(a, 'malformed')).status, 400);
        const future = await open(a, cursor(audience, channel, channel.sequence + 1));
        assert.equal(future.status, 409);
        assert.equal(future.body.details.resync, true);
      },
    );
    await t.test(
      'two session slots and global capacity are durable; observable cancellation releases subscribers',
      async () => {
        const streams = [];
        for (const actor of [a, a]) {
          const stream = await open(actor);
          assert.equal(stream.status, 200);
          await stream.frame();
          streams.push(stream);
        }
        assert.equal(
          (await open(a)).status,
          429,
          'Per-session cap applies before global capacity is full',
        );
        for (const actor of [b, b]) {
          const stream = await open(actor);
          assert.equal(stream.status, 200);
          await stream.frame();
          streams.push(stream);
        }
        const limited = await open(a);
        assert.equal(limited.status, 429);
        assert.ok(Number(limited.headers.get('retry-after')) > 0);
        const started = Date.now();
        streams.forEach((s) => s.abort());
        await zero();
        assert.ok(Date.now() - started < 5000);
        assert.equal(dispatcher.diagnostics().subscribers, 0);
        assert.equal(dispatcher.diagnostics().polling, false);
      },
    );
    await t.test(
      'committed logout immediately revokes the actual authenticated stream',
      async () => {
        const actor = await h.actor('rt-revoked@example.test');
        const stream = await open(actor);
        await stream.frame();
        const started = Date.now();
        assert.equal((await actor.client.request('/auth/logout', {})).status, 200);
        await zero();
        assert.ok(Date.now() - started < 5000);
        stream.abort();
        assert.equal((await open(actor)).status, 401);
      },
    );
    await t.test(
      'membership removal and expiry close streams without touching session activity',
      async () => {
        const before = await h.connection.db
          .collection('auth_sessions')
          .findOne({ _id: new Types.ObjectId(a.context.identity.sessionId) });
        const stream = await open(a);
        await stream.frame();
        await gateway.maintain();
        const after = await h.connection.db
          .collection('auth_sessions')
          .findOne({ _id: before._id });
        assert.equal(+after.lastActivityAt, +before.lastActivityAt);
        assert.equal(+after.idleExpiresAt, +before.idleExpiresAt);
        await h.connection.db
          .collection('workspace_memberships')
          .updateOne(
            { userId: new Types.ObjectId(a.context.userId) },
            { $set: { status: 'INACTIVE' } },
          );
        await gateway.maintain();
        await zero();
        stream.abort();
        assert.equal((await open(a)).status, 403);
        await h.connection.db
          .collection('workspace_memberships')
          .updateOne(
            { userId: new Types.ObjectId(a.context.userId) },
            { $set: { status: 'ACTIVE' } },
          );
        const expiring = await open(a);
        assert.equal(expiring.status, 200);
        await expiring.frame();
        await h.connection.db
          .collection('auth_sessions')
          .updateOne(
            { _id: before._id },
            { $set: { idleExpiresAt: new Date(+h.clock.now() - 1) } },
          );
        await gateway.maintain();
        await zero();
        expiring.abort();
        await h.connection.db
          .collection('auth_sessions')
          .updateOne({ _id: before._id }, { $set: { idleExpiresAt: before.idleExpiresAt } });
      },
    );
    await t.test(
      'retention gaps ignore TTL lag; seven-day history is independent from domain state',
      async () => {
        const channel = await repo.head(audience);
        await events().updateMany(
          { audience: audience.key },
          { $set: { expiresAt: new Date(+h.clock.now() - 1) } },
        );
        const gap = await open(a, cursor(audience, channel, 0));
        assert.equal(gap.status, 409);
        assert.equal(gap.body.details.resync, true);
        const caughtUp = await open(a, cursor(audience, channel, channel.sequence));
        assert.equal(caughtUp.status, 200);
        await caughtUp.frame();
        caughtUp.abort();
        await zero();
        assert.equal(await h.connection.db.collection('goals').countDocuments(), 1);
      },
    );
    await t.test(
      'restart retains sequence/head, recovers missed events and rejects stale leases',
      async () => {
        await repo.rate('session', 'restart-rate-proof', 1);
        await verifyOwnedDatabase(h.env.AUTH_MONGODB_URI);
        await h.app.close();
        reboot = await createAuthApplication(h.env, h.clock, false);
        await reboot.listen(0, '127.0.0.1');
        base = await reboot.getUrl();
        repo = reboot.get(RealtimeRepository);
        dispatcher = reboot.get(RealtimeDispatcher);
        gateway = reboot.get(RealtimeGateway);
        publisher = reboot.get(RealtimePublisher);
        await assert.rejects(
          repo.rate('session', 'restart-rate-proof', 1),
          (error) => error.getStatus() === 429,
        );
        const bAudience = eventAudience(b.context),
          channel = await repo.head(bAudience);
        assert.equal(channel.sequence, 2);
        const replay = await open(b, cursor(bAudience, channel, 0));
        assert.equal(replay.status, 200);
        await replay.frame();
        assert.equal((await replay.frame()).data.sequence, 1);
        replay.abort();
        await zero();
        const lease = await repo.acquire(b.context.identity.sessionId);
        await repo.release(lease);
        const replacement = await repo.acquire(b.context.identity.sessionId);
        await repo.release(lease);
        assert.equal(await repo.renew(replacement), true);
        await repo.release(replacement);
        const limits = await reboot.get(AuthSettings);
        limits.value.realtime.sessionAttempts = 2;
        // A fresh actual session has an independent reconnect bucket.
        const { Client, verified } = require('../auth/helpers.cjs');
        const {
          EMAIL_DELIVERY,
        } = require('../../dist-auth/modules/email/business/services/email-delivery');
        const client = new Client(base, h.env.AUTH_PUBLIC_ORIGIN);
        const temp = {
          ...h,
          app: reboot,
          base,
          mail: reboot.get(EMAIL_DELIVERY),
          client: () => client,
        };
        await verified(temp, client, 'rt-rate@example.test');
        const actor = { client };
        for (let n = 0; n < 2; n++) {
          const x = await open(actor);
          assert.equal(x.status, 200);
          await x.frame();
          x.abort();
          await zero();
        }
        const blocked = await open(actor);
        assert.equal(blocked.status, 429);
        assert.ok(Number(blocked.headers.get('retry-after')) >= 1);
      },
    );
  },
);

test(
  'disabled rollout creates no event infrastructure and keeps existing authenticated APIs working',
  { timeout: 60000 },
  async (t) => {
    const h = await coreHarness();
    t.after(() => h.close());
    const actor = await h.actor('rt-disabled@example.test');
    const before = (await h.connection.db.listCollections().toArray()).map((r) => r.name);
    assert.equal(
      before.some((n) => n.startsWith('realtime_')),
      false,
    );
    const response = await fetch(h.base + '/api/events/stream');
    assert.equal(response.status, 503);
    assert.equal((await actor.client.request('/auth/me')).status, 200);
    const publisher = h.app.get(RealtimePublisher);
    await h.writer.run(actor.context, ['GOAL_UPDATE'], async (tx) =>
      assert.equal(await publisher.publish(tx, actor.context, { type: 'not-registered' }), null),
    );
    assert.equal(
      (await h.connection.db.listCollections().toArray()).some((r) =>
        r.name.startsWith('realtime_'),
      ),
      false,
    );
  },
);
