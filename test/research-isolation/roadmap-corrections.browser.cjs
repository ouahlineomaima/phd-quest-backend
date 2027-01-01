// Same owned-database/static proxy pattern as the existing roadmap browser harness.
const { createServer } = require('node:http'),
  fs = require('node:fs'),
  path = require('node:path');
const { coreHarness } = require('./helpers.cjs');
async function main() {
  const root = path.resolve('../phd-quest-frontend/dist/phd-quest/browser');
  let h;
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname.startsWith('/api/')) {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const headers = { ...req.headers };
        for (const name of ['host', 'connection', 'content-length', 'accept-encoding'])
          delete headers[name];
        const reply = await fetch(h.base + url.pathname + url.search, {
          method: req.method,
          headers,
          redirect: 'manual',
          ...(!['GET', 'HEAD'].includes(req.method) ? { body: Buffer.concat(chunks) } : {}),
        });
        res.statusCode = reply.status;
        for (const [name, value] of reply.headers)
          if (
            !['set-cookie', 'content-encoding', 'transfer-encoding', 'content-length'].includes(
              name,
            )
          )
            res.setHeader(name, value);
        if (reply.headers.getSetCookie().length)
          res.setHeader('set-cookie', reply.headers.getSetCookie());
        res.end(Buffer.from(await reply.arrayBuffer()));
        return;
      }
      let file = path.resolve(root, '.' + url.pathname);
      if (
        !file.startsWith(root + path.sep) ||
        !fs.existsSync(file) ||
        fs.statSync(file).isDirectory()
      )
        file = path.join(root, 'index.html');
      res.setHeader(
        'content-type',
        {
          '.html': 'text/html',
          '.js': 'text/javascript',
          '.css': 'text/css',
          '.svg': 'image/svg+xml',
          '.json': 'application/json',
        }[path.extname(file)] ?? 'application/octet-stream',
      );
      res.end(fs.readFileSync(file));
    } catch {
      res.statusCode = 500;
      res.end('Isolated browser proxy error');
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  try {
    h = await coreHarness(false, undefined, { AUTH_PUBLIC_ORIGIN: origin });
    h.clock.now = () => new Date();
    const email = 'roadmap-corrections@example.test',
      actor = await h.actor(email);
    await h
      .get(
        'modules/research-initialization/business/services/research-initialization.service',
        'ResearchInitializationService',
      )
      .chooseEmpty(actor.context);
    const manager = h.get(
      'modules/roadmap/business/services/roadmap-management.service',
      'RoadmapManagementService',
    );
    const command = async (command) =>
      manager.execute(
        { revision: (await manager.structure(actor.context)).revision, command },
        actor.context,
      );
    await command({ type: 'setup' });
    await command({ type: 'add-year', title: 'Correction checks' });
    const dialogOnly = process.argv.includes('--dialog-only');
    if (dialogOnly) {
      const camp = (await manager.structure(actor.context)).levels[0];
      for (const cp of camp.checkpoints.filter((c) => c.mandatory))
        await command({
          type: 'validate-checkpoint',
          levelId: camp.id,
          checkpointIdentity: cp.checkpointIdentity,
          completed: true,
          evidence: '',
        });
    }
    const adventure =
      process.argv.includes('--adventure') ||
      process.argv.includes('--adventure-visual') ||
      process.argv.includes('--deadlines');
    const suite = process.argv.includes('--competition-rewards')
      ? 'competition-rewards.browser.cjs'
      : process.argv.includes('--challenge-rewards')
        ? 'challenge-rewards.browser.cjs'
        : process.argv.includes('--challenge-corrections')
          ? 'challenge-corrections.browser.cjs'
          : process.argv.includes('--challenges')
            ? 'challenges.browser.cjs'
            : process.argv.includes('--deadlines')
              ? 'roadmap-deadlines.browser.cjs'
              : adventure
                ? 'roadmap-adventure.browser.cjs'
                : 'roadmap-corrections.browser.cjs';
    const browserSuite = require('../../../phd-quest-frontend/test/design-system/' + suite);
    if (adventure) {
      const importer = h.get(
        'modules/roadmap/business/services/roadmap-import.service',
        'RoadmapImportService',
      );
      const preview = await importer.preview(browserSuite.fixture(), actor.context);
      await importer.confirm(
        {
          roadmap: preview.roadmap,
          revision: preview.revision,
          digest: preview.digest,
          confirmation: 'REPLACE ROADMAP',
        },
        actor.context,
      );
      const camp = (await manager.structure(actor.context)).levels[0];
      await command({
        type: 'validate-checkpoint',
        levelId: camp.id,
        checkpointIdentity: camp.checkpoints[0].checkpointIdentity,
        completed: true,
        evidence: '',
      });
      await command({ type: 'complete-level', levelId: camp.id, confirm: true });
    }
    await browserSuite({
      prepare: async (work) => work({ h, actor, command }),
      origin,
      email,
      env: h.env,
      dialogOnly,
      visualOnly: process.argv.includes('--adventure-visual'),
    });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await h?.close();
  }
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
