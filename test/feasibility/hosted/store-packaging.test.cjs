/* Only new hosted store wiring/guards, in a freshly owned loopback namespace. */
const test = require('node:test'),
  assert = require('node:assert/strict'),
  { randomBytes } = require('node:crypto');
const { MongoClient } = require('mongoose').mongo;
const { reserveDatabase, releaseDatabase } = require('../../safety/owned-database.cjs');
const { Store } = require('./store.cjs');
const { profile } = require('./config.cjs');
test(
  'hosted store refuses missing identity before writing; scoped fixture then exercises durable caps and allocation',
  {
    skip:
      process.env.F6_TEST_LOCAL_DB !== '1'
        ? 'Requires explicitly enabled owned loopback MongoDB; unavailable during packaging'
        : false,
  },
  async () => {
    const uri =
      'mongodb://127.0.0.1:27017/phd_quest_auth_test_' +
      randomBytes(16).toString('hex') +
      '?replicaSet=rs0&directConnection=true';
    const owner = await reserveDatabase(uri),
      database = new URL(uri).pathname.slice(1),
      fixture = new MongoClient(uri, { maxPoolSize: 2, serverSelectionTimeoutMS: 3000 });
    let refused, store;
    try {
      refused = new Store({ uri, database });
      await assert.rejects(refused.open(), /OWNER_MARKER_MISMATCH/);
      await refused.close();
      refused = null;
      await fixture.connect();
      const db = fixture.db(database);
      assert.ok(await db.collection('_test_owner').findOne({ _id: owner }));
      assert.equal(await db.collection('f6_state').countDocuments(), 0);
      await db
        .collection('_experiment_owner')
        .insertOne({ _id: 'feature-6.1-b', runId: profile.runId });
      store = new Store({ uri, database });
      await store.open();
      assert.equal(await store.admit(), true);
      const one = await store.reserve(65536, 1000),
        two = await store.reserve(65536, 1000);
      assert.ok(one && two);
      assert.equal(await store.reserve(65536, 1000), null);
      await store.release(one);
      await store.release(two);
      const allocation = await store.reserveEvents(1);
      await store.event('b', 'hosted-wiring', { allocation });
      await assert.rejects(store.event('a', 'unallocated'), /ALLOCATION_REQUIRED/);
      assert.equal((await store.f6_state.findOne({ _id: 'sequence:b' })).seq, 1);
      assert.equal((await store.f6_state.findOne({ _id: 'sequence:a' })).seq, 0);
      await store.f6_state.updateOne({ _id: 'limits' }, { $set: { requests: 200 } });
      assert.equal(await store.admit(), false);
    } finally {
      await refused?.close();
      await store?.close();
      await fixture.close();
      await releaseDatabase(uri);
    }
  },
);
