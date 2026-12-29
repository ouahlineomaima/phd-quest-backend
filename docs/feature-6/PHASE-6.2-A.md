# Phase 6.2.A — backend real-time foundation

25 December 2026. Backend implementation only; disabled by default and uncommitted for owner review. Hosted feasibility is closed and its temporary infrastructure has been removed, as confirmed by the owner. No former experimental endpoint was contacted. Phase 6.2.B is not implemented.

## Architecture and publishing

`src/modules/realtime/` follows the existing API/business/persistence boundaries. It reuses the authenticated application's existing Mongoose connection (`maxPoolSize: 5` per server), ownership markers, production database identity checks and trusted request context. No new client, broker, dependency, change stream or background worker is introduced.

Business services may import `RealtimeModule` and inject `RealtimePublisher`. Publish **inside the same existing `ResearchWriteService.run` transaction** as the business mutation:

```ts
await writer.run(context, ['GOAL_UPDATE'], async (session) => {
  // Perform the existing authorized mutation using this session.
  await publisher.publish(session, context, {
    type: RealtimeEventType.Invalidated,
    aggregate: { type: 'goals', id: goalId, version: persistedVersion },
    payload: { reason: 'updated' },
  });
});
```

The generic transaction commit scope resets on every driver transaction attempt. Publishing requires that managed scope and a trusted research context. Event insertion and audience sequence increment commit or abort with the mutation. One advisory audience signal is released only after confirmed commit; aborts and uncertain outcomes release none. Failed signals cannot turn a confirmed business commit into a reported failure: indexed recovery remains authoritative. Publishers must not retry an ambiguous business mutation blindly.

When disabled, publishing returns `null` without writes. **No existing business feature publishes yet**, and there is no public publishing endpoint. Existing Focus/social polling and REST behavior remain unchanged.

### Durable records and indexes

| Collection           | Record / indexes                                                                                                                                                                                                                                       |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `realtime_events`    | UUID `_id`, `schemaVersion: 1`, registered `type`, server-derived audience key, monotonic safe-integer `sequence`, aggregate identity/version, minimal payload, `createdAt`, `expiresAt`. Unique `(audience, sequence)` and seven-day `expiresAt` TTL. |
| `realtime_channels`  | Audience `_id`, immutable generation UUID `epoch`, current sequence. Default unique `_id`; channels outlive event retention.                                                                                                                           |
| `realtime_admission` | Durable minute counters and leased connection slots. `expiresAt` TTL and `(kind, slot, leaseUntil)` admission index, plus default unique `_id`.                                                                                                        |

The currently registered event is `sync.invalidated`. Aggregate resource types are explicitly allowlisted in `persistence/enums/realtime.enums.ts`; IDs are bounded to 160 safe characters, versions are nonnegative safe integers or UUIDs, and payload is exactly `{ reason: 'created' | 'updated' | 'deleted' | 'restored' }`. Extra fields, arbitrary types and user content are rejected. Future event schemas must be registered deliberately.

The audience is **authenticated user + authorized personal workspace**, never a query parameter or caller-supplied audience list. Cross-audience sequences have no ordering guarantee. Unique IDs support at-least-once deduplication; sequence allocation is contiguous within committed audience history.

Enabling creates these operational collections/indexes only after existing database ownership/identity checks succeed. It requires DDL privileges on that configured database; it performs no research backfill or migration. Disabled startup creates none, and subsequently disabling still accepts the known operational collections.

Seven-day expiry is checked in replay queries even before MongoDB's asynchronous TTL deletion runs. TTL never removes research, notification history or pending work. Operational replay/admission state is intentionally excluded from research backup payloads; existing backup formats and readers are unchanged. A restored/replaced operational event store requires authoritative resynchronization, not continuity of old cursors. Feature integrations must arrange appropriate invalidations for their own restore operations.

## SSE integration contract

`GET /api/events/stream`, no query parameters, actual session cookie; optional `Last-Event-ID` request header. The existing trusted production proxy/origin middleware remains in force. CORS permits this additional header only for existing configured origins. The gateway additionally rejects cross-site/untrusted-origin streams. It uses a dedicated non-touching authentication guard, not a mutation CSRF-token fetch.

Response: `text/event-stream; charset=utf-8`, `Cache-Control: no-store, private`, CDN no-store headers, `X-Accel-Buffering: no`, `nosniff`. No session cookie is renewed by this endpoint.

```text
id: v1.<workspaceId>.<userId>.<epochUUID>.<sequence>
event: ready
data: {"protocol":1,"resync":true}

id: v1.<workspaceId>.<userId>.<epochUUID>.<sequence>
event: invalidated
data: {"eventId":"<UUID>","schemaVersion":1,"type":"sync.invalidated","sequence":1,"aggregate":{"type":"goals","id":"<ID>","version":1},"payload":{"reason":"updated"},"createdAt":"<ISO UTC>"}

: heartbeat
```

- **First connection without a cursor:** starts at the current durable head; `ready.resync=true`. Establish the stream, then fetch authoritative REST snapshots. Coalesce invalidations arriving during snapshots so changes are not lost. Do not treat the initial cursor as a snapshot of research data.
- **Reconnect with cursor:** `ready.resync=false`, then replay strictly after that cursor. Keep cursor per account/workspace, apply/deduplicate events, and advance the saved cursor only after handling them. Replayed event IDs may repeat after interrupted delivery. A heartbeat has no cursor and performs no database/session write.
- Cursor syntax is bounded and versioned. Foreign user/workspace is forbidden; changed epoch, future sequence or missing/expired retained history requires full resynchronization. Cursor is routing/replay metadata, not a credential.
- Live replay gaps emit `event: resync-required` with `{ "code": "EVENT_REPLAY_GAP", "resync": true }`, then close. Reconnect without an old cursor and refresh authoritative state. EOF, timeout or network loss alone never means successful application processing.
- Frontend controlled-fetch streaming, parser, cross-tab leadership, bounded reconnect/backoff, authoritative reconciliation and proxy timeout/teardown changes belong to Phase 6.2.B. Do not activate clients against the unchanged production proxy.

### HTTP errors before streaming

Existing API error envelope is preserved. Malformed cursor: `400 EVENT_CURSOR_INVALID`; foreign cursor: `403 EVENT_CURSOR_FORBIDDEN`; gap: `409 EVENT_REPLAY_GAP` with `details.resync=true`; absent/expired/revoked session: `401 AUTH_REQUIRED`; unauthorized workspace: existing `403 WORKSPACE_ACCESS_DENIED`; admission/reconnect exhaustion: `429 EVENT_STREAM_LIMITED`, `Retry-After` and `details.retryAfterSeconds`. Invalid origin/query is 403/400. Disabled/unavailable service is 503 under the existing sanitized error filter. After headers, transport/auth errors close the stream rather than append JSON HTTP errors.

## Limits, lifecycle and resource bounds

| Configuration               | Default | Validation                                |
| --------------------------- | ------- | ----------------------------------------- |
| `REALTIME_ENABLED`          | `false` | Absent or literal `true`/`false` only     |
| `REALTIME_MAX_CONNECTIONS`  | `16`    | Integer 1–64                              |
| `REALTIME_SESSION_ATTEMPTS` | `12`    | Integer 1–60 attempts / fixed UTC minute  |
| `REALTIME_IP_ATTEMPTS`      | `60`    | Integer 1–300 attempts / fixed UTC minute |

IP keys reuse trusted-proxy client-IP resolution. HMAC-keyed dedicated durable counters do not consume the `/auth/me` or CSRF rate budgets. Reconnect clients must honor `Retry-After` and bounded jittered backoff; do not spin on 401/403/409.

Connection admission reserves two possible slots per session and a global slot atomically using expiring MongoDB leases. It is not merely an in-memory process counter. Lease identity prevents a delayed release/renewal from affecting a replacement connection. Lease transactions have a five-second timeout; leases expire after 30 seconds following a crash. All instances sharing a database must use the same capacity settings. Reducing capacity does not forcibly evict already admitted slots; use a controlled rollout.

Active audiences share indexed reads: maximum 25 events/batch, at most two concurrent batch operations, coalesced post-commit wakes and a two-second missed-signal recovery interval. Four subscribers in one audience receive the same batches without four separate finds. Catch-up continues in bounded batches. No subscriber means no dispatcher polling or authorization maintenance. Admission and explicit publishing still have their documented operational writes.

The writer has no separate JavaScript queue: Node's pending writable bytes are bounded to 64 KiB plus one 16 KiB frame (80 KiB maximum), with five-second stalled-drain disconnection and replay. Each active batch holds at most 25 minimal records; total group/subscriber state is bounded by admission. These are backend bounds, **not proof of Cloudflare edge memory/backpressure**.

Authorization is rechecked every 20 seconds with at most two concurrent stream checks. Session idle/absolute expiry and the 30-second authorization/lease deadline independently close streams, including if database revalidation stalls. Inspections never touch last activity, idle expiry or authorization fences. Committed local logout/session revocation/password reset signals immediately close that user's local streams conservatively; other valid sessions may reconnect. Cross-process revocation/membership loss is bounded by the deadline, not a broker signal.

Cancellation uses request `aborted` and response `close/error`, **not normal incoming GET `close`**. Cleanup is idempotent: remove subscriber/listeners/timers, stop polling at zero, destroy/end the response, and release exact leases. Release failure cannot retain in-memory subscribers and has a 30-second database lease fallback. Shutdown closes active streams and bounds awaiting lease releases to five seconds.

## Focused verification

Fresh loopback MongoDB replica sets and actual synthetic password registration/verification/session cookies were used through existing owned-database helpers. No existing database, accepted runtime, hosted service or production data was touched.

- Five unit cases: strict defaults/activation bounds, confirmed-commit callback lifecycle, event registration, writer bounds/teardown and stalled-consumer deadline.
- Nine enabled integration cases: atomic goal/event commit and rollback; concurrent sequences; shared missed-signal recovery; actual auth/cursor/replay DTOs; session/global admission and cancellation; immediate committed logout; membership removal/session expiry/non-touching reads; retention gaps; and application restart/lease/rate persistence.
- One disabled integration case: no operational collections created, no implicit events and existing `/auth/me` remains functional.
- Initial run: 13 passed / 3 failed results (two child cases plus their parent). Cause was a synthetic fixture restoring lowercase `active` instead of the real membership enum `ACTIVE`, causing the subsequent gap test to remain unauthorized. Correcting the fixture required no application-code change. Affected cases and their setup were rerun successfully; successful unrelated integrations were not repeated.
- Measured assertions: six concurrent publications yield contiguous unique sequences; four recipients each recover 60 events with at most six shared batches, never more than two concurrent reads; no reads over a further 2.1 seconds with zero subscribers. Session/global cap rejects excess streams with Retry-After. Actual fetch abort and committed logout each remove active streams/subscribers in under five seconds. Stalled-writer test disconnects at approximately 5,006 ms (timer scheduling overhead); queue ceiling is 81,920 bytes. Restart preserves durable cursor, event and rate state; stale lease release does not remove a replacement.
- No whole-application CPU/RSS/Atlas billing measurement was performed. Prior Phase 6.1.A/B measurements remain feasibility evidence, not production capacity guarantees.

Final results: **15/15 leaf cases PASS** (five unit, nine enabled integration, one disabled integration; 16 Node results including the enabled parent). The affected rerun reported 5/5 results including its parent. After aligning unit imports with the normal CI build output, those five unit cases also passed against `dist`; no unrelated integrations were repeated. Authenticated TypeScript build with declaration generation and the normal Nest/CI build both passed. Changed-scope ESLint, Prettier and `git diff --check` passed. Tests are registered in the existing verification configuration; unit tests use the normal `dist` build and integration tests use `dist-auth`.

## Readiness and remaining acceptance

This foundation is intended for Phase 6.2.B integration after owner review, with the feature kept off meanwhile. It does not implement frontend transport, existing feature publication, notification/reminder delivery, Web Push or hosted activation. No migration or deployment is requested.

Hosted edge cancellation at every hop and end-to-end slow-client buffering remain pre-release acceptance items. Local backend cleanup cannot erase the Phase 6.1.B reader-cancel failure or prove an unchanged proxy's behavior. Render Free remains development-only baseline: the observed approximately 15-minute idle-stream termination and cold restart require cursor recovery; SSE/heartbeats are not an always-on or punctual reminder guarantee. Hosting is decided in Phase 6.5.

**Help & Guide impact:** assessed. No user-facing workflow is added because this is a disabled backend foundation; no frontend guide content was changed. This document supplies the Phase 6.2.B contract; user-facing real-time/recovery guidance must accompany that later implementation. Existing backup help stays accurate because no research backup field changed.

No commit, push, dependency, production configuration change or deployment was performed. Existing feasibility scripts, private evidence/recovery artifacts and unrelated changes are preserved.
