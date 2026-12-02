// Separate from the legacy migration: no legacy execution guard is relaxed.
const { BSON, CORE, ACTIVITY, RESEARCH, requireThat, canonical, hash } = require('./common.cjs');
const AUTH = ['auth_users', 'auth_identities', 'workspaces', 'workspace_memberships'];
const TRANSFER = [...AUTH, ...RESEARCH, '_application_control'];
const TRANSIENT = ['auth_sessions', 'auth_tokens', 'auth_rate_limits'];
const AUTH_INDEXES = [
  {
    collection: 'auth_users',
    key: { emailNormalized: 1 },
    options: { unique: true, name: 'auth_email_unique' },
  },
  {
    collection: 'auth_identities',
    key: { userId: 1, provider: 1 },
    options: { unique: true, name: 'auth_user_provider_unique' },
  },
  {
    collection: 'auth_identities',
    key: { provider: 1, issuer: 1, subject: 1 },
    options: {
      unique: true,
      name: 'auth_external_subject_unique',
      partialFilterExpression: { provider: 'google' },
    },
  },
  {
    collection: 'workspaces',
    key: { createdBy: 1 },
    options: {
      name: 'personal_workspace_creator_unique',
      unique: true,
      partialFilterExpression: { type: 'PERSONAL' },
    },
  },
  {
    collection: 'workspace_memberships',
    key: { workspaceId: 1, userId: 1 },
    options: { name: 'workspace_member_unique', unique: true },
  },
];
const id = (value) => String(value);
const uuid = (value) => value?.toString('hex');

function settings(config) {
  const source = new URL(config.sourceUri),
    target = new URL(config.targetUri);
  const sourceName = decodeURIComponent(source.pathname.slice(1));
  const targetName = decodeURIComponent(target.pathname.slice(1));
  requireThat(!source.hash && !target.hash, 'INVALID_CONNECTION');
  const local = (url) =>
    url.protocol === 'mongodb:' && url.hostname === '127.0.0.1' && url.port === '27017';
  requireThat(local(source), 'LOCAL_SOURCE_REQUIRED');
  if (config.mode === 'synthetic') {
    const match = /^phd_quest_atlas_test_([a-f0-9]{32})_source$/.exec(sourceName);
    requireThat(
      match && local(target) && targetName === `phd_quest_atlas_test_${match[1]}_target`,
      'SYNTHETIC_NAMES_REQUIRED',
    );
  } else {
    requireThat(
      config.mode === 'atlas' &&
        sourceName === 'phd_quest_auth_dev' &&
        targetName === 'phd_quest_auth_production',
      'DATABASE_BOUNDARY_REFUSED',
    );
    requireThat(
      target.protocol === 'mongodb+srv:' &&
        target.hostname.endsWith('.mongodb.net') &&
        !target.port,
      'ATLAS_SRV_REQUIRED',
    );
  }
  for (const url of [source, target]) {
    const allowed = [
      'replicaSet',
      'directConnection',
      'retryWrites',
      'w',
      'appName',
      'authSource',
      'tls',
      'readPreference',
    ];
    requireThat(
      [...url.searchParams.keys()].every((key) => allowed.includes(key)),
      'UNSAFE_CONNECTION_OPTION',
    );
    requireThat(
      [...url.searchParams.keys()].every((key) => url.searchParams.getAll(key).length === 1),
      'DUPLICATE_CONNECTION_OPTION',
    );
    requireThat(
      !url.searchParams.has('readPreference') ||
        url.searchParams.get('readPreference') === 'primary',
      'PRIMARY_REQUIRED',
    );
    requireThat(
      !url.searchParams.has('w') || url.searchParams.get('w') === 'majority',
      'MAJORITY_REQUIRED',
    );
    requireThat(
      !url.searchParams.has('tls') || url.searchParams.get('tls') === 'true',
      'TLS_DOWNGRADE_REFUSED',
    );
  }
  if (config.mode === 'atlas')
    requireThat(
      !target.searchParams.has('directConnection') && !target.searchParams.has('replicaSet'),
      'ATLAS_TOPOLOGY_OVERRIDE_REFUSED',
    );
  requireThat(
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
      config.targetDatabaseId,
    ),
    'PRODUCTION_DATABASE_ID_REQUIRED',
  );
  return {
    sourceName,
    targetName,
    binding: hash({
      source: source.host,
      sourceName,
      target: target.host,
      targetName,
      databaseId: config.targetDatabaseId,
      mode: config.mode,
    }),
  };
}

function transferRows(bundle) {
  const rows = Object.fromEntries(
    TRANSFER.map((name) => [
      name,
      (bundle.rows[name] ?? []).map((hex) => BSON.deserialize(Buffer.from(hex, 'hex'))),
    ]),
  );
  // Revision and initialization are domain state. Old compensation receipts are not.
  rows._application_control = rows._application_control.map((row) =>
    Object.fromEntries(
      ['_id', 'workspaceId', 'revision', 'journeyInitialization']
        .filter((key) => Object.hasOwn(row, key))
        .map((key) => [key, row[key]]),
    ),
  );
  return rows;
}

function validateGraph(rows) {
  const { graph } = require('./inspection.cjs');
  const users = new Set(rows.auth_users.map((row) => id(row._id)));
  const workspaces = new Set(rows.workspaces.map((row) => id(row._id)));
  const memberships = rows.workspace_memberships;
  const unique = (values) =>
    requireThat(new Set(values).size === values.length, 'DUPLICATE_IDENTITY');
  for (const name of TRANSFER) {
    unique(rows[name].map((row) => id(row._id)));
    requireThat(
      rows[name].every((row) => row._id instanceof BSON.ObjectId),
      'INVALID_RECORD_ID',
    );
  }
  unique(rows.auth_users.map((row) => row.emailNormalized));
  unique(rows.auth_identities.map((row) => `${row.userId}:${row.provider}`));
  unique(
    rows.auth_identities
      .filter((row) => row.provider === 'google')
      .map((row) => canonical([row.issuer, row.subject])),
  );
  unique(memberships.map((row) => `${row.workspaceId}:${row.userId}`));
  unique(rows.workspaces.filter((row) => row.type === 'PERSONAL').map((row) => id(row.createdBy)));
  unique(rows._application_control.map((row) => id(row.workspaceId)));
  unique(rows.focus_sessions.map((row) => row.sessionId));
  requireThat(
    rows.auth_users.every(
      (row) =>
        typeof row.emailNormalized === 'string' &&
        ['active', 'pending_verification', 'disabled'].includes(row.status) &&
        (row.status !== 'active' || row.emailVerifiedAt instanceof Date),
    ),
    'INVALID_ACCOUNT',
  );
  for (const row of rows.auth_identities)
    requireThat(
      users.has(id(row.userId)) &&
        (row.provider === 'password'
          ? typeof row.passwordHash === 'string' && row.passwordHash.startsWith('$argon2')
          : row.provider === 'google' && Boolean(row.issuer && row.subject)),
      'INVALID_CREDENTIAL',
    );
  for (const row of memberships)
    requireThat(
      users.has(id(row.userId)) && workspaces.has(id(row.workspaceId)),
      'DANGLING_MEMBERSHIP',
    );
  for (const row of rows.workspaces)
    requireThat(
      users.has(id(row.createdBy)) &&
        memberships.some(
          (member) =>
            id(member.workspaceId) === id(row._id) &&
            id(member.userId) === id(row.createdBy) &&
            member.role === 'OWNER' &&
            member.status === 'ACTIVE',
        ),
      'WORKSPACE_OWNER_MISSING',
    );
  for (const name of [...RESEARCH, '_application_control'])
    for (const row of rows[name]) {
      requireThat(workspaces.has(id(row.workspaceId)), 'DANGLING_WORKSPACE');
      if (ACTIVITY.includes(name))
        requireThat(
          users.has(id(row.userId)) &&
            memberships.some(
              (member) =>
                id(member.workspaceId) === id(row.workspaceId) &&
                id(member.userId) === id(row.userId),
            ),
          'DANGLING_ACTIVITY_OWNER',
        );
    }
  requireThat(
    rows._application_control.every(
      (row) => Number.isSafeInteger(row.revision) && row.revision >= 0,
    ),
    'INVALID_REVISION',
  );
  requireThat(
    !rows.focus_sessions.some(
      (row) =>
        row.activeSlot === 'workspace' ||
        ['running', 'paused'].includes(row.state) ||
        row.endedAt === null,
    ),
    'ACTIVE_TIMER_REFUSED',
  );
  const warnings = [];
  for (const workspace of rows.workspaces) {
    const scoped = Object.fromEntries(
      RESEARCH.map((name) => [
        name,
        rows[name].filter((row) => id(row.workspaceId) === id(workspace._id)),
      ]),
    );
    // Core identity is workspace-scoped; reward/day identities are also user-scoped.
    for (const user of [
      null,
      ...new Set(ACTIVITY.flatMap((name) => scoped[name].map((row) => id(row.userId)))),
    ]) {
      const subset = Object.fromEntries(
        RESEARCH.map((name) => [
          name,
          CORE.includes(name)
            ? scoped[name]
            : scoped[name].filter((row) => id(row.userId) === user),
        ]),
      );
      const result = graph(subset);
      requireThat(result.defects.length === 0, 'RESEARCH_GRAPH_INVALID');
      warnings.push(...result.warnings);
    }
  }
  return [...new Set(warnings)];
}

function assertNoCollisions(source, target) {
  for (const name of TRANSFER) {
    const ids = new Set(target[name].map((row) => id(row._id)));
    requireThat(
      source[name].every((row) => !ids.has(id(row._id))),
      'RECORD_ID_COLLISION',
    );
  }
  const values = (rows) => [
    ...rows.auth_users.map((row) => `email:${row.emailNormalized}`),
    ...rows.auth_identities
      .filter((row) => row.provider === 'google')
      .map((row) => `google:${canonical([row.issuer, row.subject])}`),
    ...rows.focus_sessions.map((row) => `focus:${row.sessionId}`),
  ];
  const existing = new Set(values(target));
  requireThat(
    values(source).every((key) => !existing.has(key)),
    'ACCOUNT_OR_HISTORY_COLLISION',
  );
}

module.exports = {
  AUTH,
  AUTH_INDEXES,
  TRANSFER,
  TRANSIENT,
  settings,
  transferRows,
  validateGraph,
  assertNoCollisions,
  uuid,
};
