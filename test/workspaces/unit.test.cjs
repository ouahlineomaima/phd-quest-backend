const test = require('node:test');
const assert = require('node:assert/strict');
const { Types, model } = require('mongoose');
const { Reflector } = require('@nestjs/core');
const {
  WorkspaceType,
  WorkspaceRole,
  WorkspaceMembershipStatus,
} = require('../../dist-auth/modules/workspaces/persistence/enums/workspace.enums');
const {
  WorkspacePermission,
  PERSONAL_OWNER_PERMISSIONS,
  permissionsFor,
} = require('../../dist-auth/modules/workspaces/business/permissions');
const {
  workspaceSchema,
  membershipSchema,
} = require('../../dist-auth/modules/workspaces/persistence/models/workspace.model');
const {
  WorkspacesService,
} = require('../../dist-auth/modules/workspaces/business/services/workspaces.service');
const { WorkspaceGuard } = require('../../dist-auth/modules/workspaces/api/guards/workspace.guard');
const {
  WorkspacePermissionsGuard,
} = require('../../dist-auth/modules/workspaces/api/guards/workspace-permissions.guard');
const {
  WORKSPACE_CONTEXT,
} = require('../../dist-auth/modules/workspaces/api/contracts/workspace-context');
const {
  RequirePermissions,
  REQUIRED_PERMISSIONS,
} = require('../../dist-auth/modules/workspaces/api/decorators/workspace.decorator');
const { IDENTITY } = require('../../dist-auth/modules/auth/api/decorators/auth-policy');
const { UserStatus } = require('../../dist-auth/modules/users/persistence/enums/user-status.enum');
const id = () => new Types.ObjectId();
const context = (request, handler = () => {}) => ({
  getHandler: () => handler,
  switchToHttp: () => ({ getRequest: () => request }),
});
function fixture() {
  const user = {
    _id: id(),
    displayName: 'Zoë 博士 🧠',
    status: UserStatus.Active,
    emailVerifiedAt: new Date(),
    credentialVersion: 0,
  };
  const workspace = {
    _id: id(),
    name: user.displayName + ' Workspace',
    type: WorkspaceType.PERSONAL,
    createdBy: user._id,
  };
  const membership = {
    workspaceId: workspace._id,
    userId: user._id,
    role: WorkspaceRole.OWNER,
    status: WorkspaceMembershipStatus.ACTIVE,
  };
  return {
    user,
    workspace,
    membership,
    identity: { userId: user._id.toString(), credentialVersion: 0 },
  };
}
test('schemas enforce required fields, closed enum values, Unicode and 110-unit name boundary', () => {
  const Workspace = model('WorkspaceSchemaStageCUnit', workspaceSchema),
    Membership = model('MembershipSchemaStageCUnit', membershipSchema),
    f = fixture();
  assert.equal(new Workspace(f.workspace).validateSync(), undefined);
  assert.equal(
    new Workspace({ ...f.workspace, name: '界'.repeat(100) + ' Workspace' }).validateSync(),
    undefined,
  );
  assert.ok(new Workspace({ ...f.workspace, name: 'x'.repeat(111) }).validateSync());
  assert.ok(new Workspace({ ...f.workspace, type: 'OTHER' }).validateSync());
  assert.ok(new Membership({ workspaceId: id() }).validateSync());
  assert.equal(new Membership(f.membership).validateSync(), undefined);
  assert.ok(new Membership({ ...f.membership, role: 'SUPERUSER' }).validateSync());
  assert.throws(() => new Workspace({ ...f.workspace, permissions: ['*'] }));
});
test('explicit OWNER catalog is immutable and reserved roles/types/unknown values grant nothing', () => {
  assert.ok(Object.isFrozen(PERSONAL_OWNER_PERMISSIONS));
  assert.equal(new Set(PERSONAL_OWNER_PERMISSIONS).size, PERSONAL_OWNER_PERMISSIONS.length);
  assert.ok(PERSONAL_OWNER_PERMISSIONS.includes(WorkspacePermission.BACKUP_RESTORE));
  assert.ok(PERSONAL_OWNER_PERMISSIONS.includes(WorkspacePermission.PLAN_IMPORT));
  for (const role of [
    WorkspaceRole.ADMIN,
    WorkspaceRole.MEMBER,
    WorkspaceRole.VIEWER,
    'UNKNOWN',
    undefined,
  ])
    assert.deepEqual(permissionsFor(WorkspaceType.PERSONAL, role), []);
  for (const type of [WorkspaceType.SHARED, 'UNKNOWN', undefined])
    assert.deepEqual(permissionsFor(type, WorkspaceRole.OWNER), []);
  assert.ok(!PERSONAL_OWNER_PERMISSIONS.includes('NEW_FUTURE_PERMISSION'));
});
test('provisioning uses persisted eligibility and the caller transaction, with no repair or nested transaction', async () => {
  const f = fixture(),
    tx = { caller: 'transaction', inTransaction: () => true };
  let writes = 0;
  const users = {
    byId: async (_id, session) => {
      assert.equal(session, tx);
      return f.user;
    },
    fence: async () => f.user,
  };
  const repo = {
    personal: async () => null,
    hasMembership: async () => false,
    createPersonal: async (userId, name, session) => {
      assert.equal(userId, f.user._id);
      assert.equal(name, f.user.displayName + ' Workspace');
      assert.equal(session, tx);
      writes++;
      return f.workspace;
    },
  };
  const service = new WorkspacesService(repo, users);
  await assert.rejects(
    () => service.ensurePersonal(f.user._id, { inTransaction: () => false }),
    (e) => e.getStatus() === 500,
  );
  assert.equal(await service.ensurePersonal(f.user._id, tx), f.workspace);
  assert.equal(writes, 1);
  f.user.status = UserStatus.Disabled;
  await assert.rejects(
    () => service.ensurePersonal(f.user._id, tx),
    (e) => e.getStatus() === 401,
  );
  f.user.status = UserStatus.Unverified;
  await assert.rejects(
    () => service.ensurePersonal(f.user._id, tx),
    (e) => e.getStatus() === 401,
  );
  f.user.status = UserStatus.Active;
  repo.hasMembership = async () => true;
  await assert.rejects(
    () => service.ensurePersonal(f.user._id, tx),
    (e) => e.getStatus() === 403,
  );
  assert.equal(writes, 1);
});
test('read resolution freezes safe context and never invokes provisioning or writes', async () => {
  const f = fixture();
  let queries = 0;
  const service = new WorkspacesService(
    {
      personal: async () => {
        queries++;
        return f.workspace;
      },
      relatedMemberships: async () => [f.membership],
      createPersonal: () => assert.fail('GET must never provision'),
    },
    { byId: async () => f.user, fence: () => assert.fail('GET must never fence/write') },
  );
  const result = await service.resolve(f.identity);
  assert.equal(result.workspaceId, f.workspace._id.toString());
  assert.equal(result.userId, f.user._id.toString());
  assert.ok(
    Object.isFrozen(result) &&
      Object.isFrozen(result.permissions) &&
      Object.isFrozen(result.workspace),
  );
  assert.deepEqual(Object.keys(result.workspace).sort(), ['id', 'name', 'role', 'type']);
  await service.resolve(f.identity);
  assert.equal(queries, 2);
  f.user.credentialVersion++;
  await assert.rejects(
    () => service.resolve(f.identity),
    (e) => e.getStatus() === 401,
  );
});
test('resolution rejects missing, inactive, foreign, conflicting and unsupported membership state', async () => {
  const f = fixture();
  let rows = [f.membership],
    workspace = f.workspace;
  const service = new WorkspacesService(
    { personal: async () => workspace, relatedMemberships: async () => rows },
    { byId: async () => f.user },
  );
  for (const bad of [
    [],
    [{ ...f.membership, status: WorkspaceMembershipStatus.INACTIVE }],
    [{ ...f.membership, role: WorkspaceRole.ADMIN }],
    [{ ...f.membership, userId: id() }],
    [{ ...f.membership, workspaceId: id() }],
    [f.membership, { ...f.membership, userId: id() }],
  ]) {
    rows = bad;
    await assert.rejects(
      () => service.resolve(f.identity),
      (e) => e.getStatus() === 403,
    );
  }
  rows = [f.membership];
  workspace = { ...f.workspace, type: WorkspaceType.SHARED };
  await assert.rejects(
    () => service.resolve(f.identity),
    (e) => e.getStatus() === 403,
  );
  workspace = null;
  await assert.rejects(
    () => service.resolve(f.identity),
    (e) => e.getStatus() === 403,
  );
});
test('workspace guard uses only the server identity symbol and publishes non-enumerable context', async () => {
  const trusted = Object.freeze({ userId: 'trusted' }),
    workspace = Object.freeze({ workspaceId: 'server-resolved' });
  const guard = new WorkspaceGuard({
    resolve: async (identity) => {
      assert.equal(identity, trusted);
      return workspace;
    },
  });
  await assert.rejects(
    () =>
      guard.canActivate(
        context({ headers: { 'x-user-id': 'forged' }, query: { userId: 'forged' } }),
      ),
    (e) => e.getStatus() === 401,
  );
  const request = {
    [IDENTITY]: trusted,
    headers: { 'x-workspace-id': 'foreign' },
    query: { workspaceId: 'foreign', role: 'OWNER', permissions: ['*'] },
  };
  assert.equal(await guard.canActivate(context(request)), true);
  assert.equal(request[WORKSPACE_CONTEXT], workspace);
  assert.equal(Object.getOwnPropertyDescriptor(request, WORKSPACE_CONTEXT).enumerable, false);
  assert.equal(Object.getOwnPropertyDescriptor(request, WORKSPACE_CONTEXT).writable, false);
});
test('permission guard requires every explicit grant and rejects missing, malformed or unknown metadata', () => {
  const guard = new WorkspacePermissionsGuard(new Reflector()),
    handler = () => {},
    request = {
      [WORKSPACE_CONTEXT]: {
        role: WorkspaceRole.OWNER,
        workspace: { type: WorkspaceType.PERSONAL },
        permissions: [WorkspacePermission.WORKSPACE_READ],
      },
    };
  for (const metadata of [
    undefined,
    [],
    ['*'],
    ['FUTURE_PERMISSION'],
    [WorkspacePermission.WORKSPACE_READ, WorkspacePermission.WORKSPACE_READ],
    'WORKSPACE_READ',
    [7],
  ]) {
    Reflect.defineMetadata(REQUIRED_PERMISSIONS, metadata, handler);
    assert.throws(
      () => guard.canActivate(context(request, handler)),
      (e) => e.getStatus() === 403,
    );
  }
  Reflect.defineMetadata(
    REQUIRED_PERMISSIONS,
    [WorkspacePermission.WORKSPACE_READ, WorkspacePermission.GOAL_UPDATE],
    handler,
  );
  assert.throws(
    () => guard.canActivate(context(request, handler)),
    (e) => e.getStatus() === 403,
  );
  request[WORKSPACE_CONTEXT].permissions = [
    WorkspacePermission.WORKSPACE_READ,
    WorkspacePermission.GOAL_UPDATE,
  ];
  assert.equal(guard.canActivate(context(request, handler)), true);
  request[WORKSPACE_CONTEXT].role = WorkspaceRole.ADMIN;
  assert.throws(
    () => guard.canActivate(context(request, handler)),
    (e) => e.getStatus() === 403,
  );
  assert.throws(
    () => guard.canActivate(context({}, handler)),
    (e) => e.getStatus() === 403,
  );
});
test('RequirePermissions stores exact immutable method metadata', () => {
  class Example {
    read() {}
  }
  RequirePermissions(WorkspacePermission.WORKSPACE_READ)(
    Example.prototype,
    'read',
    Object.getOwnPropertyDescriptor(Example.prototype, 'read'),
  );
  const metadata = Reflect.getMetadata(REQUIRED_PERMISSIONS, Example.prototype.read);
  assert.deepEqual(metadata, [WorkspacePermission.WORKSPACE_READ]);
  assert.ok(Object.isFrozen(metadata));
});
