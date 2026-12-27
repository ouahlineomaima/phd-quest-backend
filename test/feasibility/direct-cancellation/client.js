/* global window, document, fetch, AbortController, TextDecoder, performance, URLSearchParams, setTimeout, clearTimeout */
(() => {
  const profile = window.DIRECT_PROFILE;
  let key = '', current;
  const check = (value, code) => { if (!value) throw Error(code); };
  function headers(omitBearer = false) {
    return { Accept: 'text/event-stream', 'Last-Event-ID': 'direct-feasibility',
      ...(!omitBearer ? { Authorization: 'Bearer ' + key } : {}) };
  }
  async function readJson(response) {
    const reader = response.body.getReader(); let text = '';
    const decoder = new TextDecoder('utf-8', { fatal: true });
    try { for (;;) { const part = await reader.read(); if (part.done) break;
      text += decoder.decode(part.value, { stream: true }); check(text.length <= 4096, 'PROBE_BODY_LIMIT'); }
      return JSON.parse(text + decoder.decode());
    } finally { void reader.cancel().catch(() => {}); }
  }
  window.directFixture = {
    configure(value) { check(/^[a-f0-9]{64}$/.test(value), 'CLIENT_KEY_INVALID'); key = value; },
    async probe({ omitBearer = false } = {}) {
      check(key, 'CONFIGURE_REQUIRED');
      const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 8000);
      try {
        const response = await fetch(profile.apiOrigin + '/probe', { method: 'GET',
          mode: 'cors', credentials: 'omit', cache: 'no-store', redirect: 'error',
          headers: headers(omitBearer), signal: controller.signal });
        return { status: response.status, body: await readJson(response),
          user: response.headers.get('X-PhDQ-User'), session: response.headers.get('X-PhDQ-Session'),
          workspace: response.headers.get('X-PhDQ-Workspace'), retryAfter: response.headers.get('Retry-After'),
          requestId: response.headers.get('X-Request-ID') };
      } catch { return { blocked: true }; } finally { clearTimeout(timer); }
    },
    async open({ caseId, cadence }) {
      check(key && window.location.origin === profile.fixtureOrigin && (!current || current.done), 'CLIENT_CONTEXT_INVALID');
      const s = current = { caseId, cadence, controller: new AbortController(), events: [],
        heartbeats: 0, bytes: 0, done: false };
      const headerTimer = setTimeout(() => s.controller.abort(), 75000);
      let response;
      try { response = await fetch(profile.apiOrigin + '/stream?' + new URLSearchParams({ caseId, cadence }), {
        mode: 'cors', credentials: 'omit', cache: 'no-store', redirect: 'error',
        headers: headers(), signal: s.controller.signal }); } finally { clearTimeout(headerTimer); }
      check(response.status === 200 && response.headers.get('content-type')?.startsWith('text/event-stream') &&
        response.headers.get('X-PhDQ-User') === 'synthetic-user' && response.headers.get('X-PhDQ-Session') === 'synthetic-session' &&
        response.headers.get('X-PhDQ-Workspace') === 'synthetic-workspace', 'STREAM_HEADERS_INVALID');
      s.reader = response.body.getReader();
      let accept, reject; const first = new Promise((resolve, fail) => { accept = resolve; reject = fail; });
      const firstTimer = setTimeout(() => { s.controller.abort(); reject(Error('FIRST_FRAME_TIMEOUT')); }, 8000);
      const decoder = new TextDecoder('utf-8', { fatal: true }); let pending = '';
      s.pump = (async () => {
        try { for (;;) {
          const part = await s.reader.read(); if (part.done) break;
          s.bytes += part.value.byteLength; check(s.bytes <= 16384, 'STREAM_BODY_LIMIT');
          pending += decoder.decode(part.value, { stream: true }); check(pending.length <= 2048, 'FRAME_LIMIT');
          for (;;) { const end = pending.indexOf('\n\n'); if (end < 0) break;
            const frame = pending.slice(0, end); pending = pending.slice(end + 2);
            if (frame.startsWith('data: ')) { const ready = JSON.parse(frame.slice(6));
              check(ready.runId === profile.runId && ready.caseId === caseId && ready.cadence === cadence, 'FRAME_CONTEXT_INVALID');
              s.ready = ready; clearTimeout(firstTimer); accept(ready); }
            if (frame === ': heartbeat') s.heartbeats++;
          }
          document.querySelector('#status').textContent = cadence + ': ' + s.bytes + ' bytes; ' + s.heartbeats + ' heartbeats';
        } } catch { s.events.push({ stage: 'reader.error', at: performance.now() }); }
        finally { clearTimeout(firstTimer); s.done = true; reject(Error('STREAM_ENDED')); }
      })();
      return first;
    },
    cancel(mode) {
      const s = current; check(s?.reader && !s.done && ['reader', 'abort'].includes(mode), 'ACTION_INVALID');
      s.events.push({ stage: 'client.' + mode, at: performance.now() });
      if (mode === 'reader') void s.reader.cancel().then(() => s.events.push({ stage: 'reader.cancel.settled', at: performance.now() }),
        () => s.events.push({ stage: 'reader.cancel.error', at: performance.now() }));
      else s.controller.abort();
      return { invoked: true, stage: mode };
    },
    status() { const s = current; return s ? { caseId: s.caseId, cadence: s.cadence, done: s.done,
      heartbeats: s.heartbeats, bytes: s.bytes, ready: s.ready, events: s.events.slice(-20) } : null; },
  };
  // Deliberately no unload/pagehide abort handler: tab-close is its own scenario.
})();
