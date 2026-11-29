const test = require('node:test');
const assert = require('node:assert/strict');
const { Types, model } = require('mongoose');
const scope = require('../../dist-auth/database/research-scope');
const {
  RESEARCH_MODELS,
  CORE_INDEXES,
} = require('../../dist-auth/database/research-persistence.module');
test('all eight research root schemas require immutable ObjectId workspace ownership', () => {
  assert.equal(RESEARCH_MODELS.length, 8);
  for (const { name, schema } of RESEARCH_MODELS) {
    const path = schema.path('workspaceId');
    assert.equal(path.options.required, true);
    assert.equal(path.options.immutable, true);
    assert.equal(path.instance, 'ObjectId');
    assert.equal(schema.options.autoIndex, false);
    assert.equal(schema.options.autoCreate, false);
    const record = new (model('OwnershipContract' + name, schema))({});
    assert.equal(record.validateSync().errors.workspaceId.kind, 'required');
  }
});

test('every mapped core route has the Stage C guard chain, explicit recognized permissions and write CSRF', () => {
  const { controllers } = require('./helpers.cjs');
  const { knownPermission } = require('../../dist-auth/modules/workspaces/business/permissions');
  let routes = 0;
  for (const controller of controllers) {
    assert.deepEqual(
      Reflect.getMetadata('__guards__', controller).map((g) => g.name),
      ['AuthGuard', 'WorkspaceGuard', 'WorkspacePermissionsGuard'],
    );
    for (const name of Object.getOwnPropertyNames(controller.prototype)) {
      const handler = controller.prototype[name];
      if (name === 'constructor' || Reflect.getMetadata('method', handler) === undefined) continue;
      routes++;
      const permissions = Reflect.getMetadata('phdq.workspace.permissions', handler);
      assert.ok(permissions.length && permissions.every(knownPermission));
      const policy = Reflect.getMetadata('phdq.auth.policy', handler);
      assert.equal(policy.session, 'required');
      assert.equal(policy.csrf, Reflect.getMetadata('method', handler) === 0 ? 'none' : 'session');
    }
  }
  assert.ok(routes > 30);
});
test('scope filters are conjunctive and payload ownership cannot replace trusted ownership', () => {
  const context = {
    workspaceId: new Types.ObjectId().toString(),
    userId: new Types.ObjectId().toString(),
  };
  context.identity = { userId: context.userId, sessionId: new Types.ObjectId().toString() };
  const filter = scope.researchFilter(context, { workspaceId: new Types.ObjectId() });
  assert.equal(filter.$and[0].workspaceId.toString(), context.workspaceId);
  const fields = scope.researchFields(context, {
    workspaceId: 'foreign',
    userId: 'foreign',
    title: 'title',
  });
  assert.equal(fields.workspaceId.toString(), context.workspaceId);
  assert.equal(fields.userId, undefined);
  for (const input of [{ workspaceId: 'foreign' }, { 'nested.userId': 'foreign' }, { $set: {} }])
    assert.throws(() => scope.researchChanges(input), { status: 400 });
  assert.throws(() => scope.researchFilter(undefined), { status: 403 });
});
test('core natural keys and revision indexes start with workspace and remain separate from activity contracts', () => {
  for (const index of CORE_INDEXES) assert.equal(Object.keys(index.key)[0], 'workspaceId');
  for (const collection of [
    'weekly_plans',
    'roadmap_levels',
    'skill_tree_state',
    '_application_control',
  ])
    assert.ok(CORE_INDEXES.some((i) => i.collection === collection && i.options.unique));
  assert.equal(
    CORE_INDEXES.some((i) => scope.ACTIVITY_COLLECTIONS.includes(i.collection)),
    false,
  );
});
test('missing scope, permission and transaction fail closed', () => {
  assert.throws(() => scope.missingResearchScope(), { status: 403 });
  assert.throws(() => scope.requireResearchPermissions(undefined, []), { status: 403 });
  assert.throws(() => scope.requireResearchTransaction(undefined), { status: 403 });
  assert.throws(() => scope.researchMissionGate(), { status: 503 });
});
test('timer contract keeps the approved per-user active-session invariant across workspaces', () => {
  const {
    ACTIVITY_OWNERSHIP_CONTRACTS: contracts,
  } = require('../../dist-auth/database/research-activity-contracts');
  for (const contract of Object.values(contracts))
    assert.deepEqual(contract.required, ['userId', 'workspaceId']);
  const active = contracts.focus_sessions.indexes.find((i) => i.partialFilterExpression);
  assert.deepEqual(active.key, { userId: 1 });
  assert.equal(active.unique, true);
  assert.deepEqual(active.partialFilterExpression, { activeSlot: 'workspace' });
});
test('persistent auth-dev refuses an unmarked database before any initialization write', async () => {
  const {
    AuthRepository,
  } = require('../../dist-auth/modules/auth/persistence/repositories/auth.repository');
  const repository = Object.create(AuthRepository.prototype);
  repository.settings = { value: { mode: 'auth-dev', database: 'phd_quest_auth_dev' } };
  repository.connection = {
    name: 'phd_quest_auth_dev',
    collection: () => ({ findOne: async () => null }),
    db: {
      listCollections: () => ({ toArray: async () => [{ name: 'weekly_plans' }] }),
      collection: () => ({ findOne: async () => null }),
    },
  };
  await assert.rejects(repository.onModuleInit(), /lacks its marker/);
});
