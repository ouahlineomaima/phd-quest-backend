const test = require('node:test');
const assert = require('node:assert/strict');
const { Types } = require('mongoose');
const { randomUUID } = require('node:crypto');
const { coreHarness } = require('./helpers.cjs');
const id = () => new Types.ObjectId().toString();
const patch = { method: 'PATCH' };
const ok = (r, status = 200) => {
  assert.equal(r.status, status, JSON.stringify(r.body));
  return r.body;
};
const plan = (weekId) => ({
  schemaVersion: 1,
  weekId,
  startDate: weekId,
  endDate: weekId,
  title: 'Same week',
  objectives: [],
  tasks: [
    {
      id: 'same-task',
      date: weekId,
      title: 'Read a paper',
      estimatedMinutes: 30,
      xpReward: 10,
      priority: 'high',
      isOptional: false,
      deliverable: 'Notes',
      status: 'pending',
      actualMinutes: 0,
    },
  ],
});
test('owned replica-set core research isolation', { timeout: 180000 }, async (t) => {
  const h = await coreHarness();
  t.after(() => h.close());
  const a = await h.actor('research-a@example.test'),
    b = await h.actor('research-b@example.test');
  const db = h.connection.db;
  const weekly = h.get(
    'modules/weekly-plans/persistence/repositories/weekly-plans.repository',
    'WeeklyPlansRepository',
  );
  const revision = async (actor) =>
    (
      await db
        .collection('_application_control')
        .findOne({ workspaceId: new Types.ObjectId(actor.context.workspaceId) })
    )?.revision ?? 0;
  const run = (actor, work) => h.writer.run(actor.context, ['PLAN_UPDATE'], work);
  let pa, pb, ga, gb, ca, cb, sa, sb, va, vb, ma, mb;
  await t.test('Mongo activates exactly the scoped supporting index contracts', async () => {
    const { CORE_INDEXES } = require('../../dist-auth/database/research-persistence.module');
    for (const expected of CORE_INDEXES) {
      const index = (await db.collection(expected.collection).indexes()).find(
        (i) => i.name === expected.options.name,
      );
      assert.ok(index);
      assert.deepEqual(index.key, expected.key);
      assert.equal(!!index.unique, !!expected.options.unique);
    }
  });
  await t.test('no research seeding, anonymous denial and protected route validation', async () => {
    for (const name of ['weekly_plans', 'goals', 'roadmap_levels', 'skill_tree_state'])
      assert.equal(await db.collection(name).countDocuments(), 0);
    assert.equal((await h.client().request('/goals')).status, 401);
    for (const path of [
      '/goals/' + id() + '/complete',
      '/weekly-plans/' + id() + '/tasks/same-task/complete',
      '/roadmap/1/complete',
      '/roadmap/import/confirm',
      '/backup/restore',
      '/focus-sessions',
    ])
      assert.equal(
        (await a.client.request(path, {})).status,
        ['/roadmap/import/confirm', '/roadmap/1/complete', '/focus-sessions'].includes(path)
          ? 400
          : 404,
      );
    await a.client.request('/roadmap');
    assert.equal(await revision(a), 0);
    assert.equal(await db.collection('_application_control').countDocuments(), 0);
  });
  await t.test(
    'same natural keys coexist across workspaces; duplicate within workspace rejected; missing ownership invisible',
    async () => {
      pa = await run(a, (s) => weekly.insert(plan('2026-11-22'), s, a.context));
      pb = await run(b, (s) => weekly.insert(plan('2026-11-22'), s, b.context));
      await assert.rejects(
        run(a, (s) => weekly.insert(plan('2026-11-22'), s, a.context)),
        (e) => e.code === 11000,
      );
      await db
        .collection('weekly_plans')
        .insertOne({ ...plan('2026-11-29'), _id: new Types.ObjectId() });
      assert.equal((await weekly.list(a.context)).length, 1);
      assert.equal(await weekly.findById(pb.id, a.context), null);
      assert.equal(await weekly.findById(id(), a.context), null);
      assert.equal(await revision(a), 1);
      assert.equal(await revision(b), 1);
      await assert.rejects(weekly.list(), { status: 403 });
      const row = await db.collection('weekly_plans').findOne({ _id: new Types.ObjectId(pa.id) });
      assert.equal(row.workspaceId.toString(), a.context.workspaceId);
      assert.equal(row.tasks[0].workspaceId, undefined);
    },
  );
  await t.test(
    'weekly description mutation and list aggregation are scoped to parent ownership',
    async () => {
      const path = (p) => '/weekly-plans/' + p + '/tasks/same-task/description';
      ok(await a.client.request(path(pa.id), { description: 'Owned description' }, patch));
      const foreign = await a.client.request(path(pb.id), { description: 'intrusion' }, patch);
      const missing = await a.client.request(path(id()), { description: 'intrusion' }, patch);
      assert.equal(foreign.status, 404);
      assert.equal(missing.status, 404);
      assert.equal((await weekly.findById(pb.id, b.context)).tasks[0].description, undefined);
      assert.equal(ok(await a.client.request('/weekly-plans')).length, 1);
    },
  );
  await t.test(
    'goals resolve only local task composites and manual progress remains independent',
    async () => {
      ga = ok(
        await a.client.request('/goals', {
          title: 'Local goal',
          type: 'research',
          linkedTaskIds: ['2026-11-22:same-task'],
        }),
        201,
      );
      gb = ok(
        await b.client.request('/goals', {
          title: 'Local goal',
          type: 'research',
          linkedTaskIds: ['2026-11-22:same-task'],
        }),
        201,
      );
      assert.equal(ga.progress.percentage, 0);
      await run(a, (s) =>
        db.collection('weekly_plans').updateOne(
          {
            _id: new Types.ObjectId(pa.id),
            workspaceId: new Types.ObjectId(a.context.workspaceId),
          },
          { $set: { 'tasks.0.status': 'completed' } },
          { session: s },
        ),
      );
      const goals = ok(await a.client.request('/goals'));
      assert.equal(goals.length, 1);
      assert.equal(goals[0].progress.percentage, 100);
      assert.equal(goals[0].status, 'active');
      assert.equal(ok(await b.client.request('/goals'))[0].progress.percentage, 0);
      assert.equal(
        (await a.client.request('/goals/' + gb.id, { title: 'intrusion' }, patch)).status,
        404,
      );
      await run(b, (s) => weekly.insert(plan('2026-12-06'), s, b.context));
      assert.equal(
        (
          await a.client.request('/goals', {
            title: 'bad',
            type: 'research',
            linkedTaskIds: ['2026-12-06:same-task'],
          })
        ).status,
        400,
      );
      assert.equal(
        (await a.client.request('/goals', { title: 'bad', workspaceId: b.context.workspaceId }))
          .status,
        400,
      );
    },
  );
  await t.test(
    'roadmap key, checkpoint identity, progress and goal links are workspace scoped',
    async () => {
      for (const actor of [a, b])
        await run(actor, (s) =>
          db.collection('roadmap_levels').insertOne(
            {
              workspaceId: new Types.ObjectId(actor.context.workspaceId),
              levelNumber: 1,
              year: 1,
              title: 'Same chapter',
              description: '',
              objectives: [],
              status: 'current',
              checkpoints: [
                {
                  id: 'same-checkpoint',
                  checkpointIdentity: randomUUID(),
                  title: 'Private checkpoint',
                  completed: false,
                  mandatory: true,
                },
              ],
            },
            { session: s },
          ),
        );
      ok(
        await a.client.request(
          '/roadmap/1/checkpoints/same-checkpoint/goals',
          { goalIds: [ga.id] },
          patch,
        ),
      );
      const foreign = await a.client.request(
        '/roadmap/1/checkpoints/same-checkpoint/goals',
        { goalIds: [gb.id] },
        patch,
      );
      assert.equal(foreign.status, 400);
      const own = ok(await a.client.request('/roadmap/1'));
      assert.equal(own.checkpoints[0].progress.percentage, 100);
      assert.equal(own.checkpoints[0].completed, false);
      assert.deepEqual(ok(await b.client.request('/roadmap/1')).checkpoints[0].goalIds, []);
    },
  );
  await t.test(
    'custom categories, skills, prerequisites, evidence and singleton state are scoped',
    async () => {
      ca = ok(
        await a.client.request('/research-skills/categories', { name: 'Same category' }),
        201,
      );
      cb = ok(
        await b.client.request('/research-skills/categories', { name: 'Same category' }),
        201,
      );
      sa = ok(
        await a.client.request('/research-skills', { name: 'Same skill', categoryId: ca.id }),
        201,
      );
      sb = ok(
        await b.client.request('/research-skills', { name: 'Same skill', categoryId: cb.id }),
        201,
      );
      for (const fields of [
        { categoryId: cb.id },
        { prerequisiteIds: [sb.id] },
        { associations: [{ sourceType: 'research_goal', sourceId: gb.id }] },
      ])
        assert.ok(
          [400, 404].includes(
            (
              await a.client.request('/research-skills', {
                name: 'bad',
                categoryId: ca.id,
                ...fields,
              })
            ).status,
          ),
        );
      const foreign = await a.client.request('/research-skills/' + sb.id),
        missing = await a.client.request('/research-skills/' + id());
      assert.equal(foreign.status, missing.status);
      assert.equal(foreign.status, 404);
      sa = ok(
        await a.client.request(
          '/research-skills/' + sa.id + '/proficiency',
          { level: 2, confirm: true, justification: 'Synthetic practice' },
          { ...patch, headers: { 'If-Match': JSON.stringify(sa.editVersion) } },
        ),
      );
      sa = ok(
        await a.client.request(
          '/research-skills/' + sa.id + '/proficiency',
          { level: 1, confirm: true, justification: 'Reassessment' },
          { ...patch, headers: { 'If-Match': JSON.stringify(sa.editVersion) } },
        ),
      );
      ok(
        await a.client.request(
          '/research-skills/' + sa.id + '/evidence',
          { title: 'Synthetic note', type: 'note', description: 'Owned evidence' },
          { headers: { 'If-Match': JSON.stringify(sa.editVersion) } },
        ),
        201,
      );
      assert.equal(
        (
          await a.client.request('/research-skills/' + sb.id + '/evidence', {
            title: 'intrusion',
            type: 'note',
          })
        ).status,
        404,
      );
      const states = await db.collection('skill_tree_state').find().toArray();
      assert.equal(states.length, 2);
      assert.notEqual(states[0]._id.toString(), states[1]._id.toString());
      assert.equal(ok(await b.client.request('/research-skills/' + sb.id)).proficiency, 0);
    },
  );
  await t.test(
    'supervisors, meetings, actions and aggregate foreign joins are isolated',
    async () => {
      va = ok(await a.client.request('/supervisors', { name: 'Same supervisor' }), 201);
      vb = ok(await b.client.request('/supervisors', { name: 'Same supervisor' }), 201);
      const meeting = (supervisor) => ({
        title: 'Same meeting',
        scheduledAt: '2026-12-01T10:00:00Z',
        type: 'online',
        supervisorIds: [supervisor],
      });
      ma = ok(await a.client.request('/supervisor-meetings', meeting(va.id)), 201);
      mb = ok(await b.client.request('/supervisor-meetings', meeting(vb.id)), 201);
      assert.equal((await a.client.request('/supervisor-meetings', meeting(vb.id))).status, 400);
      assert.equal(
        (await a.client.request('/supervisor-meetings', { ...meeting(va.id), goalIds: [gb.id] }))
          .status,
        400,
      );
      assert.equal((await a.client.request('/supervisor-meetings/' + mb.id)).status, 404);
      assert.equal(
        (await a.client.request('/supervisors/' + vb.id, { name: 'intrusion' }, patch)).status,
        404,
      );
      ok(
        await a.client.request(
          '/supervisor-meetings/' + ma.id + '/actions',
          { title: 'Read findings', phase: 'pre_meeting', linkedTaskIds: ['2026-11-22:same-task'] },
          { headers: { 'If-Match': JSON.stringify(ma.editVersion) } },
        ),
        201,
      );
      assert.equal(
        (
          await a.client.request('/supervisor-meetings/' + mb.id + '/actions', {
            title: 'intrusion',
            phase: 'pre_meeting',
          })
        ).status,
        404,
      );
      assert.equal(ok(await a.client.request('/supervisors')).length, 1);
      assert.equal(ok(await b.client.request('/supervisor-meetings/actions')).items.length, 0);
      ok(await a.client.request('/supervisor-meetings/summary'));
      ok(await a.client.request('/research-skills/summary'));
    },
  );
  await t.test(
    'transaction rollback restores both data and per-workspace revision; independent concurrent writes',
    async () => {
      const before = await revision(a),
        beforeB = await revision(b);
      await assert.rejects(
        run(a, async (s) => {
          await db.collection('goals').updateOne(
            {
              _id: new Types.ObjectId(ga.id),
              workspaceId: new Types.ObjectId(a.context.workspaceId),
            },
            { $set: { title: 'rolled back' } },
            { session: s },
          );
          throw new Error('Injected rollback');
        }),
        /Injected rollback/,
      );
      assert.equal(await revision(a), before);
      assert.equal(
        (await db.collection('goals').findOne({ _id: new Types.ObjectId(ga.id) })).title,
        'Local goal',
      );
      await Promise.all([run(a, async () => undefined), run(b, async () => undefined)]);
      assert.equal(await revision(a), before + 1);
      assert.equal(await revision(b), beforeB + 1);
    },
  );
  await t.test(
    'same-workspace optimistic record version rejects stale mutation without revision advancement',
    async () => {
      const current = ok(await a.client.request('/supervisors'))[0];
      ok(
        await a.client.request(
          '/supervisors/' + va.id,
          { notes: 'first edit' },
          { ...patch, headers: { 'If-Match': JSON.stringify(current.editVersion) } },
        ),
      );
      const before = await revision(a);
      assert.equal(
        (
          await a.client.request(
            '/supervisors/' + va.id,
            { notes: 'stale edit' },
            { ...patch, headers: { 'If-Match': JSON.stringify(current.editVersion) } },
          )
        ).status,
        409,
      );
      assert.equal(await revision(a), before);
    },
  );
  await t.test(
    'cross-workspace bulk replacement and deletion cannot affect another workspace',
    async () => {
      const roadmap = h.get(
        'modules/roadmap/persistence/repositories/roadmap.repository',
        'RoadmapRepository',
      );
      await run(a, (s) => roadmap.replace([], s, a.context));
      assert.equal(
        await db
          .collection('roadmap_levels')
          .countDocuments({ workspaceId: new Types.ObjectId(a.context.workspaceId) }),
        0,
      );
      assert.equal(
        await db
          .collection('roadmap_levels')
          .countDocuments({ workspaceId: new Types.ObjectId(b.context.workspaceId) }),
        1,
      );
      await run(a, (s) => weekly.removePlanning(pb.id, s, a.context));
      assert.ok(await weekly.findById(pb.id, b.context));
    },
  );
  await t.test(
    'planner context, projections and revisions use trusted workspace without persisting previews',
    async () => {
      const before = await revision(a);
      const context = ok(await a.client.request('/weekly-plans/planning/context?date=2026-11-22'));
      assert.equal(context.plan.id, pa.id);
      const projection = ok(
        await a.client.request('/weekly-plans/planning/preview', {
          requestId: randomUUID(),
          kind: 'create-plan',
          date: '2027-01-10',
          plan: { title: 'Draft' },
        }),
      );
      assert.equal(projection.revision, before);
      assert.equal(await revision(a), before);
      assert.equal(await weekly.exists('2027-01-10', a.context), false);
      assert.equal(
        (
          await a.client.request('/weekly-plans/planning/preview', {
            requestId: randomUUID(),
            kind: 'edit-task',
            task: { xpReward: 20 },
          })
        ).status,
        400,
      );
    },
  );
  await t.test(
    'foreign checkpoint generations and task associations are rejected, while old corrupt links reveal no foreign titles',
    async () => {
      const bLevel = await db
        .collection('roadmap_levels')
        .findOne({ workspaceId: new Types.ObjectId(b.context.workspaceId), levelNumber: 1 });
      // Workspace A deliberately has no level after its scoped replacement above.
      const result = await a.client.request('/research-skills', {
        name: 'Foreign generation',
        categoryId: ca.id,
        associations: [
          {
            sourceType: 'roadmap_checkpoint',
            sourceId: '1:same-checkpoint',
            checkpointIdentity: bLevel.checkpoints[0].checkpointIdentity,
          },
        ],
      });
      assert.equal(result.status, 400);
      const ownMeeting = ok(await a.client.request('/supervisor-meetings/' + ma.id));
      assert.equal(
        (
          await a.client.request(
            '/supervisor-meetings/' + ma.id + '/actions',
            {
              title: 'Foreign task',
              phase: 'pre_meeting',
              linkedTaskIds: ['2026-12-06:same-task'],
            },
            { headers: { 'If-Match': JSON.stringify(ownMeeting.editVersion) } },
          )
        ).status,
        400,
      );
      // Synthetic corruption is not repaired or resolved through a global category join.
      await run(a, (s) =>
        db.collection('research_skills').updateOne(
          {
            _id: new Types.ObjectId(sa.id),
            workspaceId: new Types.ObjectId(a.context.workspaceId),
          },
          { $set: { categoryId: cb.id } },
          { session: s },
        ),
      );
      const summary = ok(await a.client.request('/research-skills/summary'));
      assert.equal(summary.totalActive, 0);
      assert.equal(
        (await db.collection('research_skills').findOne({ _id: new Types.ObjectId(sa.id) }))
          .categoryId,
        cb.id,
      );
    },
  );
  await t.test(
    'all failed writes leave research records and revision unchanged; activity collections stay empty without activity mutations',
    async () => {
      const fingerprint = async () =>
        JSON.stringify(
          await Promise.all(
            [
              'goals',
              'weekly_plans',
              'roadmap_levels',
              'supervisors',
              'supervisor_meetings',
              'research_skills',
              'skill_categories',
              'skill_tree_state',
              '_application_control',
            ].map((name) => db.collection(name).find().sort({ _id: 1 }).toArray()),
          ),
        );
      const before = await fingerprint();
      assert.equal(
        (await a.client.request('/goals/' + gb.id, { title: 'Foreign change' }, patch)).status,
        404,
      );
      assert.equal(
        (await a.client.request('/research-skills/' + sb.id + '/archive', {}, patch)).status,
        404,
      );
      assert.equal(
        (await a.client.request('/supervisor-meetings/' + mb.id + '/archive', {}, patch)).status,
        404,
      );
      assert.equal(await fingerprint(), before);
      const names = (await db.listCollections().toArray()).map((row) => row.name);
      for (const name of ['focus_sessions', 'xp_transactions', 'daily_activity', 'achievements']) {
        assert.equal(names.includes(name), true);
        assert.equal(await db.collection(name).countDocuments(), 0);
      }
    },
  );
});
