const {
  BSON,
  RESEARCH,
  ACTIVITY,
  requireThat,
  canonical,
  plain,
  count,
  hash,
} = require('./common.cjs');
const { datasetDigest } = require('./snapshot.cjs');
const { TASK_REFERENCE } = require('../../dist-auth/common/identifiers');
const { calendarOrdinal } = require('../../dist-auth/common/calendar');
const {
  CORE_INDEXES,
  ACTIVITY_INDEXES,
} = require('../../dist-auth/database/research-persistence.module');
const records = (snapshot, name) =>
  Object.fromEntries(Object.entries(snapshot.data[name]).map(([c, rows]) => [c, rows.map(plain)]));
const id = (value) => String(value);
const active = (f) =>
  f.activeSlot === 'workspace' || ['running', 'paused'].includes(f.state) || f.endedAt === null;
function graph(rows) {
  const defects = [],
    warnings = [];
  const check = (ok, kind) => {
    if (!ok) defects.push(kind);
  };
  const unique = (values, kind) => check(new Set(values).size === values.length, kind);
  const tasks = new Set(),
    goals = new Set((rows.goals ?? []).map((g) => id(g._id))),
    categories = new Set((rows.skill_categories ?? []).map((c) => id(c._id))),
    skills = new Map((rows.research_skills ?? []).map((s) => [id(s._id), s])),
    supervisors = new Set((rows.supervisors ?? []).map((s) => id(s._id))),
    checkpoints = new Map();
  for (const c of RESEARCH) {
    unique(
      (rows[c] ?? []).map((r) => id(r._id)),
      'duplicate-root-id',
    );
    for (const r of rows[c] ?? []) check(r._id instanceof BSON.ObjectId, 'root-id-type');
  }
  unique(
    (rows.weekly_plans ?? []).map((p) => p.weekId),
    'duplicate-week',
  );
  unique(
    (rows.roadmap_levels ?? []).map((l) => l.levelNumber),
    'duplicate-level',
  );
  unique(
    (rows.xp_transactions ?? []).map((x) => x.sourceType + ':' + x.sourceId),
    'duplicate-reward',
  );
  unique(
    (rows.daily_activity ?? []).map((d) => d.date),
    'duplicate-day',
  );
  unique(
    (rows.achievements ?? []).map((a) => a.code),
    'duplicate-achievement',
  );
  unique(
    (rows.focus_sessions ?? []).map((f) => f.sessionId),
    'duplicate-focus-session',
  );
  check((rows.skill_tree_state ?? []).length <= 1, 'duplicate-skill-state');
  check((rows.roadmap_state ?? []).length <= 1, 'duplicate-roadmap-state');
  if ((rows.roadmap_state ?? []).length) {
    try {
      require('../../dist-auth/modules/roadmap/business/services/flexible-roadmap').validateTopology(
        rows.roadmap_levels ?? [],
        rows.roadmap_state[0],
      );
    } catch {
      check(false, 'invalid-flexible-roadmap-topology');
    }
  }
  for (const p of rows.weekly_plans ?? []) {
    unique(
      (p.tasks ?? []).map((t) => t.id),
      'duplicate-task',
    );
    for (const t of p.tasks ?? []) {
      check(
        calendarOrdinal(p.weekId) !== null &&
          typeof t.id === 'string' &&
          TASK_REFERENCE.test(p.weekId + ':' + t.id),
        'malformed-task-identity',
      );
      tasks.add(p.weekId + ':' + t.id);
    }
    for (const m of p.objectiveGoalMappings ?? []) check(goals.has(id(m.goalId)), 'objective-goal');
    for (const o of p.objectiveDetails ?? [])
      if (o.goalId) check(goals.has(id(o.goalId)), 'objective-goal');
  }
  for (const l of rows.roadmap_levels ?? [])
    for (const c of l.checkpoints ?? []) {
      const key = l.levelNumber + ':' + c.id;
      check(!checkpoints.has(key), 'duplicate-checkpoint');
      checkpoints.set(key, c);
      unique(c.goalIds ?? [], 'duplicate-checkpoint-goal');
      for (const g of c.goalIds ?? []) check(goals.has(id(g)), 'checkpoint-goal');
    }
  unique(
    [...checkpoints.values()].map((c) => c.checkpointIdentity).filter(Boolean),
    'duplicate-checkpoint-generation',
  );
  const taskLinks = (links) => {
    unique(links ?? [], 'duplicate-task-link');
    for (const t of links ?? []) check(tasks.has(t), 'dangling-task');
  };
  const checkpointLink = (key, identity) => {
    const c = checkpoints.get(key);
    if (!identity || !c || c.checkpointIdentity !== identity)
      warnings.push('unverified-historical-checkpoint');
  };
  for (const g of rows.goals ?? []) {
    taskLinks(g.linkedTaskIds);
    if (g.relatedRoadmapLevelId)
      check(
        (rows.roadmap_levels ?? []).some(
          (level) =>
            String(level._id) === g.relatedRoadmapLevelId &&
            level.levelNumber === g.relatedRoadmapLevel,
        ),
        'goal-roadmap-context',
      );
  }
  for (const s of skills.values()) {
    check(categories.has(id(s.categoryId)), 'skill-category');
    unique(s.prerequisiteIds ?? [], 'duplicate-prerequisite');
    for (const p of s.prerequisiteIds ?? []) check(skills.has(id(p)), 'skill-prerequisite');
    for (const a of s.associations ?? []) {
      if (a.sourceType === 'weekly_task') taskLinks([a.sourceId]);
      else if (a.sourceType === 'research_goal') check(goals.has(id(a.sourceId)), 'skill-goal');
      else if (a.sourceType === 'roadmap_checkpoint')
        checkpointLink(a.sourceId, a.checkpointIdentity);
      else check(false, 'unknown-association');
    }
    for (const field of ['evidence', 'proficiencyHistory'])
      unique(
        (s[field] ?? []).map((e) => e.id),
        'duplicate-' + field,
      );
  }
  const seen = new Set(),
    visiting = new Set();
  function visit(key) {
    if (visiting.has(key)) {
      check(false, 'prerequisite-cycle');
      return;
    }
    if (seen.has(key)) return;
    visiting.add(key);
    for (const p of skills.get(key)?.prerequisiteIds ?? []) if (skills.has(id(p))) visit(id(p));
    visiting.delete(key);
    seen.add(key);
  }
  for (const key of skills.keys()) visit(key);
  for (const m of rows.supervisor_meetings ?? []) {
    for (const s of m.supervisorIds ?? []) check(supervisors.has(id(s)), 'meeting-supervisor');
    for (const g of m.goalIds ?? []) check(goals.has(id(g)), 'meeting-goal');
    for (const c of m.checkpointRefs ?? [])
      checkpointLink(c.levelNumber + ':' + c.checkpointId, c.checkpointIdentity);
    unique(
      (m.actions ?? []).map((a) => a.id),
      'duplicate-meeting-action',
    );
    for (const a of m.actions ?? []) taskLinks(a.linkedTaskIds);
  }
  for (const f of rows.focus_sessions ?? [])
    if (f.taskRef && !tasks.has(f.taskRef)) warnings.push('historical-focus-task');
  const allEvents = [];
  for (const d of rows.daily_activity ?? []) {
    check(d.taskCompletionCount === (d.events ?? []).length, 'daily-count');
    for (const e of d.events ?? []) {
      allEvents.push(e.eventId);
      if (e.sourceId && !tasks.has(e.sourceId)) warnings.push('historical-activity-task');
    }
  }
  unique(allEvents, 'duplicate-activity-event');
  const resourceRows = (name) =>
    (rows[name] ?? []).map((row) => {
      const {
        _id,
        workspaceId: _workspace,
        userId: _user,
        editVersion: _edit,
        __v: _version,
        ...fields
      } = row;
      return JSON.parse(JSON.stringify({ ...fields, id: id(_id) }));
    });
  try {
    require('../../dist-auth/modules/resources/business/services/resource-backup-validation').validateResourcesBackup(
      {
        resourceCategories: resourceRows('resource_categories'),
        resources: resourceRows('resources'),
        resourceLinks: resourceRows('resource_links'),
        weeklyPlans: resourceRows('weekly_plans'),
        goals: resourceRows('goals'),
      },
      new Date().toISOString(),
    );
  } catch {
    check(false, 'resource-relationship-integrity');
  }
  return { defects, warnings };
}
function binding(rows, selected) {
  for (const field of [
    'userId',
    'workspaceId',
    'membershipId',
    'googleIdentityId',
    'passwordIdentityId',
  ])
    requireThat(
      typeof selected?.[field] === 'string' && /^[a-f0-9]{24}$/.test(selected[field]),
      'EXPLICIT_BINDING_REQUIRED',
    );
  const user = (rows.auth_users ?? []).find((u) => id(u._id) === selected.userId),
    workspace = (rows.workspaces ?? []).find((w) => id(w._id) === selected.workspaceId),
    membership = (rows.workspace_memberships ?? []).find(
      (m) => id(m._id) === selected.membershipId,
    );
  requireThat(
    user?.status === 'active' && user.emailVerifiedAt instanceof Date,
    'DESTINATION_ACCOUNT_INVALID',
  );
  requireThat(
    workspace?.type === 'PERSONAL' && id(workspace.createdBy) === selected.userId,
    'DESTINATION_WORKSPACE_INVALID',
  );
  requireThat(
    membership?.role === 'OWNER' &&
      membership.status === 'ACTIVE' &&
      id(membership.userId) === selected.userId &&
      id(membership.workspaceId) === selected.workspaceId,
    'DESTINATION_MEMBERSHIP_INVALID',
  );
  for (const [provider, field] of [
    ['google', 'googleIdentityId'],
    ['password', 'passwordIdentityId'],
  ]) {
    const identity = (rows.auth_identities ?? []).find((i) => id(i._id) === selected[field]);
    requireThat(
      identity?.provider === provider && id(identity.userId) === selected.userId,
      'DESTINATION_IDENTITY_INVALID',
    );
    requireThat(
      provider === 'google'
        ? Boolean(identity.issuer && identity.subject)
        : Boolean(identity.passwordHash),
      'DESTINATION_IDENTITY_INVALID',
    );
  }
  return { user, workspace, membership };
}
function checkIndexes(bundle, name) {
  // Reuse the accepted application's scoped index contract; no duplicate DDL implementation.
  for (const expected of [...CORE_INDEXES, ...ACTIVITY_INDEXES]) {
    const c = bundle.catalogs[name].find((c) => c.name === expected.collection),
      index = c?.indexes.find((i) => i.name === expected.options.name);
    requireThat(
      index &&
        canonical(Object.entries(index.key).map(([k, v]) => [k, Number(v)])) ===
          canonical(Object.entries(expected.key)) &&
        Boolean(index.unique) === Boolean(expected.options.unique) &&
        canonical(index.partialFilterExpression ?? null) ===
          canonical(expected.options.partialFilterExpression ?? null),
      'INCOMPATIBLE_DESTINATION_INDEX',
    );
  }
}
function inspect(bundle, sourceName, destinationName, selected) {
  const source = records(bundle, sourceName),
    destination = records(bundle, destinationName);
  const bound = binding(destination, selected),
    relationships = graph(source),
    errors = [];
  const add = (ok, code) => {
    if (!ok) errors.push(code);
  };
  for (const c of [...RESEARCH, '_application_control'])
    add(Array.isArray(source[c]) && Array.isArray(destination[c]), 'MISSING_COLLECTION');
  add(
    Object.keys(source).every((c) => [...RESEARCH, '_application_control'].includes(c)),
    'UNMAPPED_SOURCE_COLLECTION',
  );
  add(
    Object.values(source)
      .flat()
      .every((r) => !Object.hasOwn(r, 'workspaceId') && !Object.hasOwn(r, 'userId')),
    'SOURCE_ALREADY_OWNED',
  );
  for (const c of RESEARCH) {
    const destIds = new Set((destination[c] ?? []).map((r) => id(r._id)));
    add(!(source[c] ?? []).some((r) => destIds.has(id(r._id))), 'ROOT_IDENTIFIER_COLLISION');
    add(
      !(destination[c] ?? []).some((r) => id(r.workspaceId) === selected.workspaceId),
      'DESTINATION_NOT_EMPTY',
    );
  }
  const users = new Set((destination.auth_users ?? []).map((u) => id(u._id))),
    workspaces = new Set((destination.workspaces ?? []).map((w) => id(w._id)));
  for (const c of [...RESEARCH, '_application_control'])
    for (const r of destination[c] ?? []) {
      add(
        r.workspaceId instanceof BSON.ObjectId && workspaces.has(id(r.workspaceId)),
        'INVALID_EXISTING_OWNERSHIP',
      );
      if (ACTIVITY.includes(c))
        add(
          r.userId instanceof BSON.ObjectId &&
            users.has(id(r.userId)) &&
            (destination.workspace_memberships ?? []).some(
              (m) => id(m.workspaceId) === id(r.workspaceId) && id(m.userId) === id(r.userId),
            ),
          'INVALID_EXISTING_OWNERSHIP',
        );
    }
  const sessionIds = new Set((destination.focus_sessions ?? []).map((f) => f.sessionId));
  add(
    !(source.focus_sessions ?? []).some((f) => sessionIds.has(f.sessionId)),
    'FOCUS_IDENTIFIER_COLLISION',
  );
  add(
    !(source.focus_sessions ?? []).some(active) &&
      !(destination.focus_sessions ?? []).some(
        (f) => id(f.userId) === selected.userId && active(f),
      ),
    'ACTIVE_TIMER',
  );
  add(relationships.defects.length === 0, 'RELATIONSHIP_DEFECT');
  const controls = (destination._application_control ?? []).filter(
      (c) => id(c.workspaceId) === selected.workspaceId,
    ),
    legacyControls = source._application_control ?? [];
  add(
    controls.length === 1 &&
      controls[0]?._id instanceof BSON.ObjectId &&
      Number.isSafeInteger(controls[0]?.revision) &&
      controls[0].revision >= 0 &&
      !controls[0].migrationReceipt,
    'CONTROL_CONFLICT',
  );
  add(
    legacyControls.length === 1 &&
      legacyControls[0]._id === 'writes' &&
      Number.isSafeInteger(legacyControls[0].revision),
    'SOURCE_CONTROL_INVALID',
  );
  checkIndexes(bundle, destinationName);
  const bytes = Object.values(bundle.fingerprints[sourceName]).reduce((n, c) => n + c.bytes, 0);
  add(
    bytes <= 16 * 1024 * 1024 && Object.values(count(source)).reduce((n, v) => n + v, 0) <= 10000,
    'TRANSACTION_LIMIT',
  );
  return {
    errors: [...new Set(errors)],
    relationships,
    counts: count(source),
    bytes,
    sourceRevision: legacyControls[0]?.revision,
    destinationRevision: controls[0]?.revision,
    control: controls[0],
    bound,
    sourceFingerprint: datasetDigest(bundle, sourceName),
    destinationFingerprint: datasetDigest(bundle, destinationName),
    source,
    destination,
  };
}
function transform(bytes, collection, selected) {
  const doc = require('./common.cjs').decode(bytes);
  requireThat(
    RESEARCH.includes(collection) &&
      !Object.hasOwn(doc, 'workspaceId') &&
      !Object.hasOwn(doc, 'userId'),
    'INVALID_TRANSFORMATION',
  );
  doc.workspaceId = new BSON.ObjectId(selected.workspaceId);
  if (ACTIVITY.includes(collection)) doc.userId = new BSON.ObjectId(selected.userId);
  return doc;
}
function projection(rows, today = '2026-12-01') {
  const tasks = new Map(
    (rows.weekly_plans ?? []).flatMap((p) =>
      (p.tasks ?? []).map((t) => [p.weekId + ':' + t.id, t]),
    ),
  );
  const {
    goalProgress,
    goalContribution,
  } = require('../../dist-auth/modules/goals/business/services/goal-progress');
  const { streaks } = require('../../dist-auth/modules/daily-activity/business/services/streaks');
  const goals = (rows.goals ?? []).map((g) => ({
    ...g,
    progress: goalProgress((g.linkedTaskIds ?? []).map((ref) => tasks.get(ref))),
  }));
  const byId = new Map(goals.map((g) => [id(g._id), g]));
  return {
    taskStates: [...tasks].map(([ref, t]) => [ref, t.status, t.actualMinutes, t.firstCompletedAt]),
    goals: goals.map((g) => [id(g._id), g.status, g.progress]),
    checkpoints: (rows.roadmap_levels ?? []).flatMap((l) =>
      (l.checkpoints ?? []).map((c) => [
        l.levelNumber,
        c.id,
        c.completed,
        c.goalIds?.length
          ? Math.round(
              (100 * c.goalIds.reduce((n, g) => n + goalContribution(byId.get(g)), 0)) /
                c.goalIds.length,
            )
          : null,
      ]),
    ),
    xp: (rows.xp_transactions ?? []).reduce((n, x) => n + x.amount, 0),
    streaks: streaks(
      (rows.daily_activity ?? []).map((d) => d.date),
      today,
    ),
    achievements: (rows.achievements ?? []).map((a) => [a.code, a.unlockedAt]),
    skills: (rows.research_skills ?? []).map((s) => [
      id(s._id),
      s.proficiency,
      s.proficiencyHistory,
      s.evidence,
    ]),
    focus: (rows.focus_sessions ?? []).map((f) => [
      f.sessionId,
      f.state,
      f.focusedSeconds,
      f.appliedAt,
      f.appliedMinutes,
    ]),
    meetings: rows.supervisor_meetings ?? [],
  };
}
module.exports = {
  records,
  graph,
  binding,
  checkIndexes,
  inspect,
  transform,
  projection,
  active,
  hash,
};
