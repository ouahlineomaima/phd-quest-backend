const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Types } = require('mongoose');
const { coreHarness } = require('../research-isolation/helpers.cjs');
const {
  resourceUrl,
  resourceProvider,
} = require('../../dist-auth/modules/resources/business/services/resource-rules');
const {
  ResourcesService,
} = require('../../dist-auth/modules/resources/business/services/resources.service');
const {
  ResourcesRepository,
} = require('../../dist-auth/modules/resources/persistence/repositories/resources.repository');
const ok = (response) => {
  assert.ok([200, 201].includes(response.status), JSON.stringify(response.body));
  return response.body;
};
const match = (row) => ({ headers: { 'if-match': '"' + row.editVersion + '"' } });
const inputTask = (id = 'read', date = '2026-12-07') => ({
  id,
  date,
  title: 'Read methodology',
  estimatedMinutes: 25,
  xpReward: 10,
  priority: 'medium',
  isOptional: false,
  deliverable: 'Reading notes',
});
const importPlan = (weekId = '2026-12-20') => ({
  schemaVersion: 1,
  weekId,
  startDate: weekId,
  endDate: '2026-12-26',
  title: 'Literature review',
  objectives: ['Synthesize evidence'],
  tasks: [inputTask('synthesize', '2026-12-21')],
});
async function preview(actor, fields) {
  return ok(
    await actor.client.request('/weekly-plans/planning/preview', {
      requestId: randomUUID(),
      ...fields,
    }),
  );
}
async function confirm(actor, draft) {
  return ok(
    await actor.client.request('/weekly-plans/planning/confirm', {
      command: draft.command,
      revision: draft.revision,
      digest: draft.digest,
    }),
  );
}
async function planCommand(actor, fields) {
  const draft = await preview(actor, fields);
  assert.equal(draft.canConfirm, true, JSON.stringify(draft.issues));
  return confirm(actor, draft);
}

test('conservative URL normalization preserves query, fragment and path identity without fetching', () => {
  const parsed = resourceUrl('  HTTPS://Example.COM:443/Research/Notes?q=A&q=B#Section  ');
  assert.equal(parsed.url, 'HTTPS://Example.COM:443/Research/Notes?q=A&q=B#Section');
  assert.equal(parsed.normalizedUrl, 'https://example.com/Research/Notes?q=A&q=B#Section');
  assert.notEqual(
    parsed.normalizedUrl,
    resourceUrl('https://example.com/research/Notes?q=A&q=B#Section').normalizedUrl,
  );
  assert.notEqual(
    parsed.normalizedUrl,
    resourceUrl('https://example.com/Research/Notes?q=B&q=A#Section').normalizedUrl,
  );
  for (const url of [
    'javascript:alert(1)',
    'file:///private',
    'ftp://example.com',
    'https://user:secret@example.test',
    'not a URL',
    'https://exa mple.test',
  ])
    assert.throws(() => resourceUrl(url), { status: 400 });
  assert.equal(resourceProvider('https://chatgpt.com/c/example'), 'ChatGPT');
  assert.equal(resourceProvider('https://chatgpt.com.attacker.test/x'), 'Website');
});

test(
  'isolated resource API, import, lifecycle and backup integrity',
  { timeout: 240000 },
  async (t) => {
    const h = await coreHarness();
    t.after(() => h.close());
    h.clock.instant = Date.parse('2026-12-07T12:00:00Z');
    const a = await h.actor('resources-a@example.test'),
      b = await h.actor('resources-b@example.test');
    const call = async (path, body, options) => ok(await a.client.request(path, body, options));
    const db = h.connection.db;
    const scoped = { workspaceId: new Types.ObjectId(a.context.workspaceId) };
    const resourceNames = ['resource_categories', 'resources', 'resource_links'];
    const snapshot = async (names = resourceNames) =>
      JSON.stringify(
        await Promise.all(
          names.map((name) => db.collection(name).find(scoped).sort({ _id: 1 }).toArray()),
        ),
      );
    let categories, category, resource, goalId, plan;

    await t.test(
      'GETs never initialize; default initialization is explicit, idempotent and archive-safe',
      async () => {
        const before = await snapshot([...resourceNames, '_application_control']);
        assert.equal((await call('/resource-categories')).pagination.total, 0);
        assert.equal((await call('/resources')).pagination.total, 0);
        assert.equal(await snapshot([...resourceNames, '_application_control']), before);
        categories = (await call('/resource-categories/initialize', {})).items;
        assert.equal(categories.length, 8);
        const initializedSnapshot = await snapshot([...resourceNames, '_application_control']);
        const again = (await call('/resource-categories/initialize', {})).items;
        assert.deepEqual(again, categories);
        assert.equal(
          await snapshot([...resourceNames, '_application_control']),
          initializedSnapshot,
        );
        category = categories[0];
        const archived = await call(
          '/resource-categories/' + category.id + '/archive',
          {},
          match(category),
        );
        const initialized = (await call('/resource-categories/initialize', {})).items.find(
          (row) => row.id === category.id,
        );
        assert.equal(initialized.archivedAt, archived.archivedAt);
        category = await call(
          '/resource-categories/' + category.id + '/restore',
          {},
          match(archived),
        );
        assert.equal(
          (
            await a.client.request(
              '/resource-categories/' + category.id,
              { confirmation: 'DELETE CATEGORY' },
              { method: 'DELETE', ...match(category) },
            )
          ).status,
          409,
        );
        assert.equal(
          (
            await a.client.request('/resource-categories', {
              name: 'ai CONVERSATION',
              icon: 'link',
              color: 'purple',
            })
          ).status,
          409,
        );
      },
    );

    await t.test(
      'initialization preserves a preexisting customized/archived default-name category',
      async () => {
        const actor = await h.actor('resource-custom-default@example.test');
        const saved = ok(
          await actor.client.request('/resource-categories', {
            name: 'Website',
            icon: 'notes',
            color: 'gold',
          }),
        );
        const archived = ok(
          await actor.client.request(
            '/resource-categories/' + saved.id + '/archive',
            {},
            match(saved),
          ),
        );
        const defaults = ok(
          await actor.client.request('/resource-categories/initialize', {}),
        ).items;
        assert.deepEqual(
          defaults.find((row) => row.id === saved.id),
          archived,
        );
        assert.equal(defaults.length, 8);
        assert.equal(
          ok(await actor.client.request('/resource-categories?status=all&pageSize=50')).pagination
            .total,
          8,
        );
      },
    );
    await t.test(
      'custom category edit, ordering, stale protection, archive, restoration and unused deletion',
      async () => {
        let custom = await call('/resource-categories', {
          name: 'Methods',
          icon: 'book',
          color: 'cyan',
        });
        const old = custom;
        custom = await call(
          '/resource-categories/' + custom.id,
          { name: 'Methods & tools', icon: 'file', color: 'green' },
          { method: 'PATCH', ...match(custom) },
        );
        assert.equal(
          (await a.client.request('/resource-categories/' + custom.id + '/archive', {}, match(old)))
            .status,
          409,
        );
        const list = await call('/resource-categories?pageSize=50');
        const ids = list.items.map((row) => row.id).reverse();
        await call('/resource-categories/reorder', { categoryIds: ids, revision: list.revision });
        assert.deepEqual(
          (await call('/resource-categories?pageSize=50')).items.map((row) => row.id),
          ids,
        );
        assert.equal(
          (
            await a.client.request('/resource-categories/reorder', {
              categoryIds: ids,
              revision: list.revision,
            })
          ).status,
          409,
        );
        custom = (await call('/resource-categories?pageSize=50')).items.find(
          (row) => row.id === custom.id,
        );
        custom = await call('/resource-categories/' + custom.id + '/archive', {}, match(custom));
        await call(
          '/resource-categories/' + custom.id,
          { confirmation: 'DELETE CATEGORY' },
          { method: 'DELETE', ...match(custom) },
        );
        assert.equal((await call('/resource-categories?status=all')).pagination.total, 8);
      },
    );

    await t.test('existing planning contract creates activities; linking does not', async () => {
      const result = await planCommand(a, {
        kind: 'create-plan',
        date: '2026-12-07',
        plan: {
          title: 'Synthetic planning',
          tasks: [inputTask()],
          goals: [{ title: 'Methodology goal', scope: 'research' }],
        },
      });
      plan = result.plans[0];
      goalId = result.goals[0].id;
      const before = await snapshot([
        'weekly_plans',
        'goals',
        'xp_transactions',
        'daily_activity',
        'achievements',
      ]);
      const created = await call('/resources', {
        categoryId: category.id,
        title: 'Methodology discussion',
        url: 'HTTPS://ChatGPT.com:443/c/Example?q=keep#Notes',
        links: [
          { targetType: 'task', targetRef: plan.weekId + ':read' },
          { targetType: 'goal', targetRef: goalId },
        ],
      });
      resource = created.resource;
      assert.equal(created.reused, false);
      assert.equal(resource.provider, 'ChatGPT');
      assert.equal(resource.normalizedUrl, 'https://chatgpt.com/c/Example?q=keep#Notes');
      assert.equal(resource.workspaceId, undefined);
      assert.equal((await call('/resources/' + resource.id + '/links')).pagination.total, 2);
      const counted = await call('/resources/' + resource.id);
      assert.deepEqual(counted.linkCounts, { tasks: 1, goals: 1, total: 2 });
      const taskPage = await call(
        '/resources/' + resource.id + '/links?targetType=task&pageSize=1',
      );
      const goalPage = await call(
        '/resources/' + resource.id + '/links?targetType=goal&pageSize=1',
      );
      assert.equal(taskPage.pagination.total, 1);
      assert.equal(goalPage.pagination.total, 1);
      assert.equal(taskPage.items[0].target.title, 'Read methodology');
      assert.equal(goalPage.items[0].target.title, 'Methodology goal');
      const options = await call(
        '/resources/activities?resourceId=' +
          resource.id +
          '&targetType=task&pageSize=1&search=method',
      );
      assert.equal(options.pagination.total, 1);
      assert.equal(options.items[0].targetRef, plan.weekId + ':read');
      assert.equal(options.items[0].linked, true);
      assert.equal(Object.hasOwn(options.items[0], 'workspaceId'), false);
      assert.equal(
        (
          await call(
            '/resources/activities?resourceId=' + resource.id + '&targetType=goal&search=Method',
          )
        ).items[0].targetRef,
        goalId,
      );
      assert.equal(
        (
          await call(
            '/resources/activities?resourceId=' + resource.id + '&targetType=task&search=%2E%2A',
          )
        ).pagination.total,
        0,
      );
      assert.equal(
        (
          await b.client.request(
            '/resources/activities?resourceId=' + resource.id + '&targetType=task',
          )
        ).status,
        404,
      );
      assert.equal(
        (
          await a.client.request(
            '/resources/activities?resourceId=' + resource.id + '&targetType=wrong',
          )
        ).status,
        400,
      );
      assert.equal(
        (await a.client.request('/resources/' + resource.id + '/links?targetType=other')).status,
        400,
      );
      await call('/resources/' + resource.id + '/links', {
        links: [{ targetType: 'task', targetRef: plan.weekId + ':read' }],
      });
      assert.equal((await call('/resources/' + resource.id + '/links')).pagination.total, 2);
      assert.equal(
        (await call('/resources/targets/task/' + encodeURIComponent(plan.weekId + ':read')))
          .items[0].resource.id,
        resource.id,
      );
      assert.equal(
        await snapshot([
          'weekly_plans',
          'goals',
          'xp_transactions',
          'daily_activity',
          'achievements',
        ]),
        before,
      );
      for (const target of [
        { targetType: 'task', targetRef: 'read' },
        { targetType: 'task', targetRef: plan.weekId + ':missing' },
        { targetType: 'goal', targetRef: new Types.ObjectId().toString() },
      ])
        assert.equal(
          (await a.client.request('/resources/' + resource.id + '/links', { links: [target] }))
            .status,
          400,
        );
    });

    await t.test(
      'URL duplicates, concurrent creation and explicit reuse preserve metadata',
      async () => {
        const body = {
          categoryId: category.id,
          title: 'Should not overwrite',
          url: resource.normalizedUrl,
        };
        assert.equal((await a.client.request('/resources', body)).status, 409);
        const reused = await call('/resources', { ...body, reuseExisting: true });
        assert.equal(reused.resource.title, resource.title);
        assert.equal(reused.resource.id, resource.id);
        const candidate = {
          categoryId: category.id,
          title: 'Concurrent URL',
          url: 'https://example.test/concurrent',
        };
        const results = await Promise.all([
          a.client.request('/resources', candidate),
          a.client.request('/resources', candidate),
        ]);
        assert.deepEqual(results.map((row) => row.status).sort(), [201, 409]);
        assert.equal(
          await db
            .collection('resources')
            .countDocuments({ ...scoped, normalizedUrl: candidate.url }),
          1,
        );
        const reusedConcurrent = await Promise.all([
          a.client.request('/resources', { ...candidate, reuseExisting: true }),
          a.client.request('/resources', { ...candidate, reuseExisting: true }),
        ]);
        assert.equal(new Set(reusedConcurrent.map((row) => ok(row).resource.id)).size, 1);
        const invalid = await a.client.request('/resources', {
          ...candidate,
          url: 'javascript:alert(1)',
        });
        assert.equal(invalid.status, 400);
      },
    );

    await t.test(
      'bounded database pagination, filters, literal search, sorting and safe DTOs',
      async () => {
        for (let i = 0; i < 6; i++)
          await call('/resources', {
            categoryId: category.id,
            title: 'Paper ' + i,
            url: 'https://arxiv.org/abs/test-' + i,
            provider: 'Manual provider',
          });
        const first = await call('/resources?sort=title&provider=Manual%20provider');
        assert.equal(first.pagination.pageSize, 5);
        assert.equal(first.pagination.total, 6);
        assert.equal(first.items.length, 5);
        const last = await call('/resources?sort=title&provider=Manual%20provider&page=2');
        assert.equal(last.items.length, 1);
        assert.equal(last.pagination.hasNext, false);
        assert.equal(new Set([...first.items, ...last.items].map((row) => row.id)).size, 6);
        assert.equal(
          (await call('/resources?search=Paper%202&categoryId=' + category.id)).pagination.total,
          1,
        );
        assert.equal((await call('/resources?search=%2E%2A')).pagination.total, 0);
        for (const query of [
          'page=0',
          'pageSize=51',
          'status=unknown',
          'sort=__proto__',
          'workspaceId=' + b.context.workspaceId,
        ])
          assert.equal((await a.client.request('/resources?' + query)).status, 400);
        const repo = h.app.get(ResourcesRepository),
          original = repo.collection.bind(repo),
          limits = [],
          offsets = [];
        repo.collection = (name) => {
          const collection = original(name);
          if (name !== 'resources') return collection;
          return new Proxy(collection, {
            get(target, key) {
              if (key !== 'find') {
                const value = Reflect.get(target, key);
                return typeof value === 'function' ? value.bind(target) : value;
              }
              return (...args) => {
                const cursor = target.find(...args),
                  limit = cursor.limit.bind(cursor),
                  skip = cursor.skip.bind(cursor);
                cursor.limit = (value) => {
                  limits.push(value);
                  return limit(value);
                };
                cursor.skip = (value) => {
                  offsets.push(value);
                  return skip(value);
                };
                return cursor;
              };
            },
          });
        };
        try {
          await call('/resources?page=2&pageSize=5');
        } finally {
          repo.collection = original;
        }
        assert.ok(limits.includes(5));
        assert.ok(offsets.includes(5));
      },
    );

    await t.test(
      'ownership, authentication, CSRF, permission and malformed-body protections',
      async () => {
        assert.equal((await h.client().request('/resources')).status, 401);
        assert.equal((await b.client.request('/resources/' + resource.id)).status, 404);
        assert.equal(
          (
            await b.client.request('/resources/' + resource.id + '/links', {
              links: [{ targetType: 'goal', targetRef: goalId }],
            })
          ).status,
          404,
        );
        assert.equal(
          (
            await b.client.request('/resources', {
              categoryId: category.id,
              title: 'Cross workspace',
              url: 'https://example.test/cross',
            })
          ).status,
          404,
        );
        assert.equal(
          (
            await a.client.request('/resources', {
              categoryId: category.id,
              title: 'No owner field',
              url: 'https://example.test/x',
              workspaceId: b.context.workspaceId,
            })
          ).status,
          400,
        );
        assert.equal(
          (
            await a.client.request(
              '/resources',
              { categoryId: category.id, title: 'Bad CSRF', url: 'https://example.test/x' },
              { headers: { 'X-CSRF-Token': 'wrong' } },
            )
          ).status,
          403,
        );
        assert.throws(
          () =>
            h.app
              .get(ResourcesService)
              .list(
                { page: 1, pageSize: 5, status: 'all', sort: 'updated' },
                { ...a.context, permissions: [] },
              ),
          { status: 403 },
        );
      },
    );

    await t.test(
      'editing, archive and restore preserve associations; unused category rule includes archived records',
      async () => {
        const custom = await call('/resource-categories', {
          name: 'Reading',
          icon: 'book',
          color: 'gold',
        });
        resource = await call(
          '/resources/' + resource.id,
          {
            categoryId: custom.id,
            title: 'Edited discussion',
            url: resource.url,
            provider: 'Research assistant',
            description: 'Preserved notes',
          },
          { method: 'PATCH', ...match(resource) },
        );
        resource = await call('/resources/' + resource.id + '/archive', {}, match(resource));
        assert.equal((await call('/resources/' + resource.id + '/links')).pagination.total, 2);
        assert.equal(
          (
            await a.client.request(
              '/resource-categories/' + custom.id,
              { confirmation: 'DELETE CATEGORY' },
              { method: 'DELETE', ...match(custom) },
            )
          ).status,
          409,
        );
        assert.equal(
          (
            await a.client.request('/resources', {
              categoryId: custom.id,
              title: 'Ignored',
              url: resource.url,
              reuseExisting: true,
            })
          ).status,
          409,
        );
        const reused = await call('/resources', {
          categoryId: custom.id,
          title: 'Ignored',
          url: resource.url,
          reuseExisting: true,
          archivedResolution: 'restore',
        });
        resource = reused.resource;
        assert.equal(resource.archivedAt, null);
        assert.equal(resource.provider, 'Research assistant');
        assert.equal((await call('/resources?status=archived')).pagination.total, 0);
      },
    );

    await t.test(
      'rescheduling preserves composite identity links and permitted task deletion cleans links atomically',
      async () => {
        const moved = await planCommand(a, {
          kind: 'move-task',
          planId: plan.id,
          editVersion: plan.editVersion,
          taskId: 'read',
          date: '2026-12-14',
          plan: { title: 'Moved work' },
        });
        plan = moved.plans.find((row) => row.weekId === '2026-12-13');
        const links = await call('/resources/' + resource.id + '/links');
        assert.equal(
          links.items.find((row) => row.targetType === 'task').targetRef,
          '2026-12-13:read',
        );
        await planCommand(a, {
          kind: 'delete-task',
          planId: plan.id,
          editVersion: plan.editVersion,
          taskId: 'read',
          confirmation: 'DELETE TASK',
        });
        assert.equal((await call('/resources/' + resource.id + '/links')).pagination.total, 1);
        assert.equal((await call('/resources/' + resource.id)).title, 'Edited discussion');
      },
    );

    await t.test(
      'association deletion requires an impact-bound preview and stale/tampered requests are rejected',
      async () => {
        let draft = await call('/resources/' + resource.id + '/delete/preview', {});
        assert.deepEqual(draft.impact, { tasks: 0, goals: 1, total: 1 });
        const payload = {
          revision: draft.revision,
          digest: '0'.repeat(64),
          confirmation: 'DELETE RESOURCE',
        };
        assert.equal(
          (
            await a.client.request('/resources/' + resource.id, payload, {
              method: 'DELETE',
              ...match(resource),
            })
          ).status,
          409,
        );
        await call('/resources/' + resource.id + '/links', {
          links: [{ targetType: 'goal', targetRef: goalId }],
        });
        assert.equal(
          (
            await a.client.request(
              '/resources/' + resource.id,
              { ...payload, digest: draft.digest },
              { method: 'DELETE', ...match(resource) },
            )
          ).status,
          409,
        );
        draft = await call('/resources/' + resource.id + '/delete/preview', {});
        await call(
          '/resources/' + resource.id,
          { revision: draft.revision, digest: draft.digest, confirmation: 'DELETE RESOURCE' },
          { method: 'DELETE', ...match(resource) },
        );
        assert.equal(
          await db
            .collection('resource_links')
            .countDocuments({ ...scoped, resourceId: resource.id }),
          0,
        );
        assert.equal((await a.client.request('/resources/' + resource.id)).status, 404);
      },
    );

    let imported;
    await t.test(
      'legacy imports remain valid; resource preview is read-only and unknown categories require resolution',
      async () => {
        const legacy = importPlan();
        const without = ok(await a.client.request('/weekly-plans/import/preview', legacy));
        assert.equal(without.canImport, true);
        const input = {
          ...legacy,
          resourceImport: {
            resources: [
              {
                id: 'R1',
                title: 'Evidence library',
                url: 'https://example.test/Review?x=1#Evidence',
                category: 'Evidence sources',
              },
            ],
            links: {
              tasks: [{ taskId: 'synthesize', resourceIds: ['R1'] }],
              goals: [{ goalId: 'objective:0', resourceIds: ['R1'] }],
            },
          },
        };
        const before = await snapshot([
          ...resourceNames,
          'weekly_plans',
          'goals',
          '_application_control',
        ]);
        let draft = await preview(a, { kind: 'import', importedPlan: input });
        assert.equal(draft.canConfirm, false);
        assert.equal(draft.resourceImport.proposedCategories[0].name, 'Evidence sources');
        assert.ok(draft.issues.some((issue) => issue.code === 'RESOURCE_CATEGORY_REQUIRED'));
        assert.equal(
          await snapshot([...resourceNames, 'weekly_plans', 'goals', '_application_control']),
          before,
        );
        assert.equal(
          (
            await a.client.request('/weekly-plans/planning/confirm', {
              command: draft.command,
              revision: draft.revision,
              digest: draft.digest,
            })
          ).status,
          409,
        );
        draft = await preview(a, {
          kind: 'import',
          importedPlan: input,
          resourceResolutions: { categories: [{ category: 'Evidence sources', action: 'create' }] },
        });
        assert.equal(draft.canConfirm, true, JSON.stringify(draft.issues));
        const result = await confirm(a, draft);
        imported = result.resourceImport.resources[0].resource;
        assert.equal((await call('/resources/' + imported.id + '/links')).pagination.total, 2);
        assert.equal(
          Object.hasOwn(
            await db.collection('weekly_plans').findOne({ ...scoped, weekId: input.weekId }),
            'resourceImport',
          ),
          false,
        );
      },
    );

    await t.test(
      'repeated import reuses URLs and links without overwriting metadata; standalone resources are supported',
      async () => {
        const input = {
          ...importPlan(),
          resourceImport: {
            resources: [
              {
                id: 'R1',
                title: 'Should not overwrite',
                url: imported.url,
                category: 'Evidence sources',
                provider: 'Ignored override',
              },
            ],
            links: {
              tasks: [{ taskId: 'synthesize', resourceIds: ['R1'] }],
              goals: [{ goalId: 'objective:0', resourceIds: ['R1'] }],
            },
          },
        };
        const result = await planCommand(a, { kind: 'import', importedPlan: input });
        assert.equal(result.resourceImport.resources[0].action, 'reuse');
        assert.equal((await call('/resources/' + imported.id)).title, imported.title);
        assert.equal((await call('/resources/' + imported.id + '/links')).pagination.total, 2);
        const standalone = {
          ...input,
          resourceImport: {
            resources: [
              {
                id: 'R2',
                title: 'Standalone notes',
                url: 'https://example.test/standalone',
                category: 'Evidence sources',
              },
            ],
          },
        };
        const added = await planCommand(a, {
          kind: 'import',
          importedPlan: standalone,
          importMode: 'metadata',
        });
        assert.equal(added.resourceImport.links.length, 0);
        assert.equal(
          (await call('/resources/' + added.resourceImport.resources[0].resource.id + '/links'))
            .pagination.total,
          0,
        );
      },
    );

    await t.test(
      'missing and ambiguous references, malformed payloads, archive and category conflicts never write',
      async () => {
        const base = {
          ...importPlan(),
          resourceImport: {
            resources: [
              { id: 'R1', title: 'Existing', url: imported.url, category: category.name },
            ],
            links: {
              tasks: [{ taskId: 'missing', resourceIds: ['R1'] }],
              goals: [{ goalId: 'G1', resourceIds: ['R1'] }],
            },
          },
        };
        const draft = await preview(a, { kind: 'import', importedPlan: base });
        assert.equal(draft.canConfirm, false);
        assert.ok(draft.issues.some((issue) => issue.code === 'RESOURCE_CATEGORY_CONFLICT'));
        assert.ok(draft.issues.some((issue) => issue.code === 'RESOURCE_TARGET_INVALID'));
        imported = await call('/resources/' + imported.id + '/archive', {}, match(imported));
        const input = {
          ...base,
          resourceImport: {
            resources: [{ ...base.resourceImport.resources[0], category: 'Evidence sources' }],
            links: { goals: [{ goalId: 'G1', resourceIds: ['R1'] }] },
          },
        };
        let archived = await preview(a, {
          kind: 'import',
          importedPlan: input,
          resourceResolutions: { goals: [{ sourceId: 'G1', goalId }] },
        });
        assert.equal(archived.canConfirm, false);
        assert.ok(archived.issues.some((issue) => issue.code === 'RESOURCE_ARCHIVED'));
        archived = await preview(a, {
          kind: 'import',
          importedPlan: input,
          resourceResolutions: {
            goals: [{ sourceId: 'G1', goalId }],
            archivedResources: [{ resourceId: 'R1', action: 'restore' }],
          },
        });
        assert.equal(archived.canConfirm, true, JSON.stringify(archived.issues));
        await confirm(a, archived);
        imported = await call('/resources/' + imported.id);
        assert.equal(imported.archivedAt, null);
        const invalid = structuredClone(input);
        invalid.resourceImport.resources.push(invalid.resourceImport.resources[0]);
        assert.equal(
          (
            await a.client.request('/weekly-plans/planning/preview', {
              requestId: randomUUID(),
              kind: 'import',
              importedPlan: invalid,
            })
          ).status,
          400,
        );
        invalid.resourceImport.resources = [
          { ...invalid.resourceImport.resources[0], unexpected: true },
        ];
        assert.equal(
          (
            await a.client.request('/weekly-plans/planning/preview', {
              requestId: randomUUID(),
              kind: 'import',
              importedPlan: invalid,
            })
          ).status,
          400,
        );
      },
    );

    await t.test(
      'published complete resource example validates and persists task/goal associations',
      async () => {
        const input = require('../../../phd-quest-frontend/public/help/examples/weekly-plan.resources.v1.example.json');
        const draft = await preview(a, { kind: 'import', importedPlan: input });
        assert.equal(draft.canConfirm, true, JSON.stringify(draft.issues));
        const result = await confirm(a, draft);
        assert.equal(result.resourceImport.resources.length, 2);
        const row = result.resourceImport.resources.find((item) => item.sourceId === 'R1').resource;
        assert.deepEqual((await call('/resources/' + row.id)).linkCounts, {
          tasks: 1,
          goals: 1,
          total: 2,
        });
        const again = await preview(a, { kind: 'import', importedPlan: input });
        assert.equal(again.canConfirm, true, JSON.stringify(again.issues));
        await confirm(a, again);
        assert.deepEqual((await call('/resources/' + row.id)).linkCounts, {
          tasks: 1,
          goals: 1,
          total: 2,
        });
      },
    );
    await t.test(
      'resource changes invalidate planning proofs; forged and cross-workspace confirmations fail',
      async () => {
        const draft = await preview(a, {
          kind: 'import',
          importedPlan: {
            ...importPlan(),
            resourceImport: {
              resources: [
                {
                  id: 'R1',
                  title: 'Proof',
                  url: 'https://example.test/proof',
                  category: category.name,
                },
              ],
            },
          },
        });
        assert.equal(draft.canConfirm, true);
        const forged = structuredClone(draft.command);
        forged.importedPlan.resourceImport.resources[0].url += '-changed';
        assert.equal(
          (
            await a.client.request('/weekly-plans/planning/confirm', {
              command: forged,
              revision: draft.revision,
              digest: draft.digest,
            })
          ).status,
          409,
        );
        assert.equal(
          (
            await b.client.request('/weekly-plans/planning/confirm', {
              command: draft.command,
              revision: draft.revision,
              digest: draft.digest,
            })
          ).status,
          409,
        );
        await call('/resources', {
          categoryId: category.id,
          title: 'Workspace changed',
          url: 'https://example.test/revision',
        });
        assert.equal(
          (
            await a.client.request('/weekly-plans/planning/confirm', {
              command: draft.command,
              revision: draft.revision,
              digest: draft.digest,
            })
          ).status,
          409,
        );
        assert.equal(
          await db
            .collection('resources')
            .countDocuments({ ...scoped, normalizedUrl: 'https://example.test/proof' }),
          0,
        );
      },
    );

    await t.test(
      'late import failure rolls back plan, goal, category, resource and association writes together',
      async () => {
        const input = {
          schemaVersion: 1,
          weekId: '2027-01-03',
          startDate: '2027-01-03',
          endDate: '2027-01-09',
          title: 'Atomic rollback',
          objectives: ['New goal'],
          tasks: [inputTask('atomic', '2027-01-04')],
          resourceImport: {
            resources: [
              {
                id: 'RA',
                title: 'Atomic resource',
                url: 'https://example.test/atomic',
                category: 'Atomic category',
              },
            ],
            links: { tasks: [{ taskId: 'atomic', resourceIds: ['RA'] }] },
          },
        };
        const draft = await preview(a, {
          kind: 'import',
          importedPlan: input,
          resourceResolutions: { categories: [{ category: 'Atomic category', action: 'create' }] },
        });
        assert.equal(draft.canConfirm, true);
        const repo = h.app.get(ResourcesRepository),
          insert = repo.addLinks.bind(repo);
        const before = await snapshot([
          ...resourceNames,
          'weekly_plans',
          'goals',
          '_application_control',
        ]);
        repo.addLinks = async (...args) => {
          await insert(...args);
          throw new Error('Synthetic late transfer failure');
        };
        try {
          assert.equal(
            (
              await a.client.request('/weekly-plans/planning/confirm', {
                command: draft.command,
                revision: draft.revision,
                digest: draft.digest,
              })
            ).status,
            500,
          );
        } finally {
          repo.addLinks = insert;
        }
        assert.equal(
          await snapshot([...resourceNames, 'weekly_plans', 'goals', '_application_control']),
          before,
        );
      },
    );

    await t.test(
      'unlinking retains resources; archiving goals retains associations; permitted plan deletion cleans task links',
      async () => {
        const created = await planCommand(a, {
          kind: 'create-plan',
          date: '2027-02-01',
          plan: { title: 'Removable plan', tasks: [inputTask('cleanup', '2027-02-01')] },
        });
        const fresh = created.plans.find((row) => row.weekId === '2027-01-31');
        await call('/resources/' + imported.id + '/links', {
          links: [{ targetType: 'task', targetRef: fresh.weekId + ':cleanup' }],
        });
        const linked = (await call('/resources/' + imported.id + '/links?pageSize=50')).items;
        const goalLink = linked.find(
          (row) => row.targetType === 'goal' && row.targetRef === goalId,
        );
        await call('/resources/' + imported.id + '/links/' + goalLink.id, {}, { method: 'DELETE' });
        assert.equal((await call('/resources/' + imported.id)).id, imported.id);
        await call('/resources/' + imported.id + '/links', {
          links: [{ targetType: 'goal', targetRef: goalId }],
        });
        const goal = (await call('/goals')).find((row) => row.id === goalId);
        const planningVersion = goal.editVersion;
        const archive = await preview(a, {
          kind: 'goal-action',
          goalId,
          goalVersion: planningVersion,
          goalAction: 'archive',
          confirmation: 'ARCHIVE GOAL',
        });
        assert.equal(archive.canConfirm, true, JSON.stringify(archive.issues));
        await confirm(a, archive);
        assert.ok(
          (await call('/resources/' + imported.id + '/links?pageSize=50')).items.some(
            (row) => row.targetRef === goalId,
          ),
        );
        await planCommand(a, {
          kind: 'delete-plan',
          planId: fresh.id,
          editVersion: fresh.editVersion,
          confirmation: 'DELETE PLAN',
        });
        assert.equal(
          await db.collection('resource_links').countDocuments({
            ...scoped,
            targetType: 'task',
            targetRef: fresh.weekId + ':cleanup',
          }),
          0,
        );
      },
    );

    await t.test(
      'new backup export, strict validation and actual restore remap every relationship without source mutation',
      async () => {
        const before = await snapshot();
        const backup = await call('/backup/export');
        assert.ok(backup.data.resourceCategories.length >= 8);
        assert.ok(backup.data.resources.length > 0);
        assert.ok(backup.data.resourceLinks.length >= 2);
        for (const row of [
          ...backup.data.resourceCategories,
          ...backup.data.resources,
          ...backup.data.resourceLinks,
        ]) {
          assert.equal(row.workspaceId, undefined);
          assert.equal(row.editVersion, undefined);
        }
        for (const damage of [
          (copy) => {
            copy.data.resourceLinks[0].resourceId = new Types.ObjectId().toString();
          },
          (copy) => {
            copy.data.resources[0].categoryId = new Types.ObjectId().toString();
          },
          (copy) => {
            copy.data.resourceLinks[0].targetType = 'goal';
            copy.data.resourceLinks[0].targetRef = new Types.ObjectId().toString();
          },
          (copy) => {
            copy.data.resources[0].workspaceId = b.context.workspaceId;
          },
          (copy) => {
            copy.data.resources[0].normalizedUrl += '-wrong';
          },
        ]) {
          const bad = structuredClone(backup);
          damage(bad);
          assert.equal((await b.client.request('/backup/preview', { backup: bad })).status, 400);
        }
        const draft = ok(await b.client.request('/backup/preview', { backup }));
        ok(
          await b.client.request('/backup/import', {
            backup,
            revision: draft.revision,
            digest: draft.digest,
            confirmation: 'REPLACE ALL DATA',
          }),
        );
        const restored = ok(await b.client.request('/backup/export'));
        assert.equal(restored.data.resources.length, backup.data.resources.length);
        const originalIds = new Set(backup.data.resources.map((row) => row.id));
        assert.ok(restored.data.resources.every((row) => !originalIds.has(row.id)));
        const newResources = new Set(restored.data.resources.map((row) => row.id)),
          newCategories = new Set(restored.data.resourceCategories.map((row) => row.id)),
          newGoals = new Set(restored.data.goals.map((row) => row.id));
        assert.ok(restored.data.resources.every((row) => newCategories.has(row.categoryId)));
        assert.ok(
          restored.data.resourceLinks.every(
            (row) =>
              newResources.has(row.resourceId) &&
              (row.targetType !== 'goal' || newGoals.has(row.targetRef)),
          ),
        );
        assert.deepEqual(
          restored.data.resourceLinks
            .filter((row) => row.targetType === 'task')
            .map((row) => row.targetRef)
            .sort(),
          backup.data.resourceLinks
            .filter((row) => row.targetType === 'task')
            .map((row) => row.targetRef)
            .sort(),
        );
        const restoredResource = ok(
          await b.client.request('/resources/' + restored.data.resources[0].id),
        );
        assert.notEqual(
          restoredResource.editVersion,
          (await call('/resources/' + backup.data.resources[0].id)).editVersion,
        );
        assert.equal(await snapshot(), before);
      },
    );

    await t.test(
      'old V1 and V2 backups without resource sections remain restorable and no defaults are silently backfilled',
      async () => {
        const backup = await call('/backup/export');
        for (const section of ['resourceCategories', 'resources', 'resourceLinks']) {
          delete backup.data[section];
          delete backup.counts[section];
        }
        for (const schemaVersion of [1, 2]) {
          backup.schemaVersion = schemaVersion;
          if (schemaVersion === 2) {
            backup.data.roadmapState = [
              {
                id: new Types.ObjectId().toString(),
                modelVersion: 2,
                nextLevelNumber: 1,
                years: [],
              },
            ];
            backup.counts.roadmapState = 1;
          }
          const draft = ok(await b.client.request('/backup/preview', { backup }));
          ok(
            await b.client.request('/backup/import', {
              backup,
              revision: draft.revision,
              digest: draft.digest,
              confirmation: 'REPLACE ALL DATA',
            }),
          );
          assert.equal(ok(await b.client.request('/resources?status=all')).pagination.total, 0);
          assert.equal(
            ok(await b.client.request('/resource-categories?status=all')).pagination.total,
            0,
          );
        }
      },
    );
  },
);
