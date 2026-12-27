const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { profile, check } = require('./settings.cjs');
async function createFixture({ port = 19081, apiOrigin = profile.apiOrigin, localTest = false } = {}) {
  const target = new URL(apiOrigin);
  check(apiOrigin === profile.apiOrigin || (localTest && target.protocol === 'http:' &&
    ['127.0.0.1', 'localhost'].includes(target.hostname) && target.origin === apiOrigin), 'FIXTURE_TARGET_FORBIDDEN');
  check(port === 19081 || (localTest && port === 0), 'FIXTURE_PORT_FORBIDDEN');
  const server = http.createServer((req, res) => {
    const allowedHost = ['localhost:' + server.address().port, '127.0.0.1:' + server.address().port];
    if (!allowedHost.includes(req.headers.host) || req.method !== 'GET') { res.writeHead(403); res.end(); return; }
    const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; script-src 'self'; connect-src " + apiOrigin };
    if (req.url === '/favicon.ico') { res.writeHead(204, headers); res.end(); return; }
    if (req.url === '/profile.js') {
      res.writeHead(200, { ...headers, 'Content-Type': 'text/javascript; charset=utf-8' });
      res.end('window.DIRECT_PROFILE=' + JSON.stringify({ runId: profile.runId, apiOrigin,
        fixtureOrigin: 'http://localhost:' + server.address().port }) + ';'); return;
    }
    const file = { '/': ['index.html', 'text/html'], '/client.js': ['client.js', 'text/javascript'] }[req.url];
    if (!file) { res.writeHead(404, headers); res.end(); return; }
    res.writeHead(200, { ...headers, 'Content-Type': file[1] + '; charset=utf-8' });
    res.end(fs.readFileSync(path.join(__dirname, file[0])));
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
  return { server, origin: 'http://localhost:' + server.address().port,
    wrongOrigin: 'http://127.0.0.1:' + server.address().port,
    async close() { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); } };
}
module.exports = { createFixture };
