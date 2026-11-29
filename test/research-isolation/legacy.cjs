// Adapter for historical single-actor assertions, not a production compatibility API.
// Actual services, guards, repositories and transaction fences remain in use.
const assert = require('node:assert/strict');
const { Types } = require('mongoose');
const { coreHarness, load, CoreTestModule } = require('./helpers.cjs');
const arities = require('./legacy-methods.json');
const { createAuthApplication } = require('../../dist-auth/auth/auth-application');
const {
  initialRoadmap,
} = require('../../dist-auth/modules/roadmap/business/services/roadmap-seed');
const {
  ACHIEVEMENT_DEFINITIONS,
} = require('../../dist-auth/modules/achievements/business/services/achievement-definitions');
const {
  CORE_COLLECTIONS,
  ACTIVITY_COLLECTIONS,
} = require('../../dist-auth/database/research-scope');
const { ApplicationClock } = require('../../dist-auth/common/application-clock');
const hosts = new Map();
const originalNow = require('mongoose').now;
async function ownedFetch(url, options = {}) {
  const entry = hosts.get(new URL(url).origin);
  assert.ok(entry, 'Only this test process’s authenticated owned API may be called');
  entry.selectClock();
  const client = entry.actor.client;
  return fetch(url, {
    ...options,
    headers: {
      cookie: [...client.jar].map(([k, v]) => k + '=' + v).join('; '),
      origin: client.origin,
      'x-phdq-auth': '1',
      'x-csrf-token': client.csrf,
      ...Object.fromEntries(
        Object.entries(options.headers ?? {}).map(([key, value]) => [key.toLowerCase(), value]),
      ),
    },
  });
}
async function legacyHarness({ seed = true, uri } = {}) {
  const h = await coreHarness(true, uri),
    actor = await h.actor('legacy-fixture@example.test');
  h.app.get(ApplicationClock).now = () => new Date();
  const originalApp = h.app;
  const workspaceId = new Types.ObjectId(actor.context.workspaceId),
    userId = new Types.ObjectId(actor.context.userId);
  const selectClock = () => {
    h.connection.base.now = () => h.app.get(ApplicationClock).now();
  };
  const scope = (name) =>
    ACTIVITY_COLLECTIONS.includes(name) ? { workspaceId, userId } : { workspaceId };
  const collection = (name) => {
    const raw = h.connection.collection(name);
    if (![...CORE_COLLECTIONS, ...ACTIVITY_COLLECTIONS].includes(name)) return raw;
    const filter = (query) => {
      const fields = { ...query };
      if (name === '_application_control' && fields._id === 'writes') delete fields._id;
      return { $and: [scope(name), fields] };
    };
    return new Proxy(raw, {
      get(target, key) {
        const fn = target[key];
        if (typeof fn !== 'function') return fn;
        return (...args) => {
          selectClock();
          if (['insertOne', 'insertMany'].includes(key))
            args[0] = Array.isArray(args[0])
              ? args[0].map((row) => ({ ...row, ...scope(name) }))
              : { ...args[0], ...scope(name) };
          if (
            [
              'find',
              'findOne',
              'countDocuments',
              'updateOne',
              'updateMany',
              'deleteOne',
              'deleteMany',
              'replaceOne',
            ].includes(key)
          )
            args[0] = filter(args[0]);
          return fn.apply(target, args);
        };
      },
    });
  };
  const connection = new Proxy(h.connection, {
    get(_target, key) {
      const target = h.connection;
      if (key === 'collection') return collection;
      const value = target[key];
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  const proxies = new WeakMap();
  function scoped(value) {
    if (!value || !arities[value.constructor?.name]) return value;
    if (proxies.has(value)) return proxies.get(value);
    const methods = arities[value.constructor.name];
    const proxy = new Proxy(value, {
      get(target, key) {
        const fn = target[key];
        if (typeof fn !== 'function' || methods[key] === undefined) return fn;
        return (...args) => {
          selectClock();
          const count = methods[key];
          if (args.length <= count) {
            while (args.length < count) args.push(undefined);
            args.push(actor.context);
          }
          // Historical repository fixture setup still joins the real guarded writer.
          if (value.constructor.name === 'WeeklyPlansRepository' && key === 'insert' && !args[1])
            return h.writer.run(actor.context, ['PLAN_CREATE'], (s) =>
              fn.call(target, args[0], s, actor.context),
            );
          return fn.apply(target, args);
        };
      },
      set(target, key, v) {
        target[key] = v;
        return true;
      },
    });
    proxies.set(value, proxy);
    return proxy;
  }
  const app = new Proxy(
    {},
    {
      get(_target, key) {
        if (key === 'get')
          return (token) => {
            if (token === 'DatabaseConnection') return connection;
            if (token?.name === 'ConfigService') return h.app.get(ApplicationClock).config;
            return scoped(h.app.get(token));
          };
        if (key === 'close') return cleanup;
        if (key === 'restart') return restart;
        const value = h.app[key];
        return typeof value === 'function' ? value.bind(h.app) : value;
      },
    },
  );
  let origin;
  function registerHost() {
    origin = new URL(h.base).origin;
    hosts.set(origin, { actor, selectClock });
    actor.client.base = h.base;
  }
  async function cleanup() {
    hosts.delete(origin);
    if (h.app !== originalApp) await h.app.close();
    await h.close();
    if (!hosts.size) require('mongoose').now = originalNow;
  }
  async function restart() {
    const nowProvider = h.app.get(ApplicationClock).now;
    hosts.delete(origin);
    await h.app.close();
    h.app = await createAuthApplication(h.env, h.clock, false, [{ module: CoreTestModule }]);
    await h.app.listen(0, '127.0.0.1');
    h.base = await h.app.getUrl();
    h.app.get(ApplicationClock).now = nowProvider;
    h.connection = h.app.get('DatabaseConnection');
    h.writer = h.app.get(load('database/research-write.service', 'ResearchWriteService'));
    registerHost();
    return app;
  }
  registerHost();
  selectClock();
  // Explicit synthetic setup; no production initialization path is enabled.
  if (seed) {
    const at = h.clock.now();
    await h.connection
      .collection('roadmap_levels')
      .insertMany(
        initialRoadmap().map((level) => ({ ...level, workspaceId, createdAt: at, updatedAt: at })),
      );
    await h.connection.collection('achievements').insertMany(
      ACHIEVEMENT_DEFINITIONS.map((definition) => ({
        ...definition,
        workspaceId,
        userId,
        unlockedAt: null,
        createdAt: at,
        updatedAt: at,
      })),
    );
  }
  await h.connection.collection('_application_control').insertOne({ workspaceId, revision: 0 });
  return {
    app,
    connection,
    base: h.base + '/api',
    cleanup,
    fetch: ownedFetch,
    actor,
    h,
    selectClock,
  };
}
// Compare historical contents and typed associations independently of globally
// remapped identities. All non-identity fields (including text and dates) remain.
function portableData(data) {
  const copy = structuredClone(data),
    maps = {};
  for (const [section, rows] of Object.entries(copy))
    maps[section] = new Map(rows.map((row, index) => [row.id, section + ':' + index]));
  const mapped = (section, id) => {
    if (id == null) return id;
    if (!maps[section]) maps[section] = new Map();
    if (!maps[section].has(id))
      maps[section].set(id, 'missing:' + section + ':' + maps[section].size);
    return maps[section].get(id);
  };
  const generations = new Map(),
    sessions = new Map();
  const identity = (map, id) => {
    if (!map.has(id)) map.set(id, 'identity:' + map.size);
    return map.get(id);
  };
  for (const [section, rows] of Object.entries(copy))
    for (const row of rows) {
      row.id = mapped(section, row.id);
      if (section === 'weeklyPlans') {
        for (const o of row.objectiveDetails ?? [])
          if (o.goalId) o.goalId = mapped('goals', o.goalId);
        for (const m of row.objectiveGoalMappings ?? []) m.goalId = mapped('goals', m.goalId);
      }
      if (section === 'goals')
        for (const source of row.migrationSources ?? []) {
          source.planId = mapped('weeklyPlans', source.planId);
          if (source.originalGoalId) source.originalGoalId = mapped('goals', source.originalGoalId);
        }
      if (section === 'roadmapLevels')
        for (const c of row.checkpoints) {
          if (c.checkpointIdentity)
            c.checkpointIdentity = identity(generations, c.checkpointIdentity);
          if (c.goalIds) c.goalIds = c.goalIds.map((id) => mapped('goals', id));
        }
      if (section === 'xpTransactions')
        row.metadata.planId = mapped('weeklyPlans', row.metadata.planId);
      if (section === 'dailyActivity')
        for (const event of row.events) event.planId = mapped('weeklyPlans', event.planId);
      if (section === 'focusSessions') row.sessionId = identity(sessions, row.sessionId);
      if (section === 'supervisorMeetings') {
        row.supervisorIds = row.supervisorIds.map((id) => mapped('supervisors', id));
        row.goalIds = row.goalIds.map((id) => mapped('goals', id));
        for (const ref of row.checkpointRefs)
          if (ref.checkpointIdentity)
            ref.checkpointIdentity = identity(generations, ref.checkpointIdentity);
      }
      if (section === 'researchSkills') {
        row.categoryId = mapped('skillCategories', row.categoryId);
        row.prerequisiteIds = row.prerequisiteIds.map((id) => mapped('researchSkills', id));
        for (const link of row.associations) {
          if (link.sourceType === 'research_goal') link.sourceId = mapped('goals', link.sourceId);
          if (link.checkpointIdentity)
            link.checkpointIdentity = identity(generations, link.checkpointIdentity);
        }
      }
    }
  return copy;
}
module.exports = { legacyHarness, ownedFetch, portableData };
