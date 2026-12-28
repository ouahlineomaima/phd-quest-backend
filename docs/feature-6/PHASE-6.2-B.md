# Phase 6.2.B — proxy and frontend real-time foundation

**Latest owner decision - 27 December 2026:** SSE investigation is suspended indefinitely. Preserve this disabled foundation and all assertions/evidence; Phase 6.2.B is not accepted or enabled. Direct browser-to-Render SSE is **UNVERIFIED**: both direct runs stopped before cancellation cases. This is distinct from the measured Pages relay failure. The owner confirmed deletion of the final temporary service for `d4df6c21`, unchanged production resources and scoped retirement of its two keys; cleanup is complete with separate redaction/hash evidence. Historical branches, journals and original evidence remain intact. Continue only after approval of the [polling-based Feature 6 plan](POLLING-CONTINUATION-PLAN.md). Earlier investigation/setup instructions below are historical, not authorization to resume experiments. Help & Guide impact: none from closure/planning.

25 December 2026. Phase 6.2.A is accepted; its implementation remains preserved and uncommitted. This phase adds opt-in transport and consumer plumbing only. Existing features, polling, REST commands and UI do not register consumers or open streams. No hosted resource was contacted or created. No production configuration, database or deployment was changed.

**Current status — 26 December 2026:** the subsequently authorized, version-matched Linux comparison completed. All four cancellation cases failed the unchanged five-second criterion. The issue reproduces on both platforms; Phase 6.2.B acceptance remains blocked. See the completed Linux comparison below; earlier unavailable-engine notes are historical.

Source/release review subsequently identified upstream cancellation defects and one justified stable binary candidate, workerd `1.20261016.1`. Its initial approved comparison stopped at a missing-system-CA startup prerequisite. The owner then approved a bounded disposable trust-store correction: startup passed, but **all four unchanged candidate cancellation cases failed** the five-second criterion. See the TLS prerequisite correction below. No dependency upgrade or application correction was made; acceptance remains blocked.

**Hosted follow-up — 26 December 2026:** the separately approved isolated run `3fe78c78` completed once: two direct Render controls PASS; all twelve native/relay Pages cancellation cases FAIL the unchanged five-second criterion. Quiet cases required fixture expiry; heartbeat cases closed naturally but late. No sanitized Worker records were retained, so exact hop attribution remains UNVERIFIED. The owner confirmed temporary Render suspension; approval is false and the attempt consumed. See [hosted results](PHASE-6.2-B-HOSTED-RESULTS.md) and [closed handoff](PHASE-6.2-B-HOSTED-HANDOFF.md). Earlier no-hosted-access statements describe the original local implementation only. Application code remains unchanged and disabled by default; acceptance remains blocked.

**Hosted cleanup complete — 26 December 2026:** the owner confirmed all five manual cleanup checks, deletion of the exact temporary Render service and Pages project, and unchanged production resources. Run `3fe78c78` is **CLOSED — MEASURED FAILURE — CLEANUP COMPLETE**. Only the three experiment keys were logically retired from the three local credential files; configuration structure remains, with a separate redaction/hash receipt. Measurement evidence, original hashes, consumed journal, experimental branch, application changes and disabled-by-default foundation remain preserved. No hosted request, build, test, commit or push was performed for cleanup. Physical erasure is not guaranteed. See the [cleanup completion record](PHASE-6.2-B-CLEANUP-READINESS.md). Phase 6.2.B remains blocked; stop for architectural alternatives review. Help & Guide impact: none.

**Direct-SSE follow-up - 27 December 2026:** fresh run `957ebd06` was invoked once but stopped on the first readiness response's aggregate guard, before browser/CORS/cancellation cases. The rejected counters were not retained, so the exact cause is unresolved and browser-direct feasibility is UNVERIFIED, not a measured SSE failure. The owner confirmed temporary Render suspension; local approval is false and the journal consumed. See [direct attempt results](PHASE-6.2-B.2-DIRECT-SSE-RESULTS.md). No retry, source correction, ticket implementation or later-phase work occurred. Foundation remains disabled and Phase 6.2.B blocked; stop for results review and cleanup approval. Help & Guide impact: none.

## Changed components

Frontend repository:

- `hosting/cloudflare/api-proxy.mjs`: streaming-only cursor forwarding, separate header deadline and body lifetime, explicit upstream abort/reader cancellation and bounded demand-driven relay.
- `wrangler.toml`: explicit `enable_request_signal` compatibility flag. Existing production/preview bindings, origins and secrets are unchanged.
- `src/app/core/services/realtime-protocol.ts`: incremental fatal UTF-8/SSE parsing, scoped versioned cursor and registered invalidation validation.
- `realtime-connection.ts`: scoped controlled-fetch transport, coalesced reconciliation, replay, acknowledgements, lifecycle and consumer dispatch.
- `realtime.service.ts`: opt-in Angular facade using actual authentication state/generation and `SyncRecovery`.
- `sync-leader.ts`: optional expiring storage lease fallback and page lifecycle handling for the new stream caller only. Existing callers retain their previous behavior.
- `sync-recovery.ts`: accepts strictly scoped event cooldown broadcasts. Existing admission/recovery behavior is preserved.
- `test/realtime/`, quality scope and verification configuration: focused parser/client/proxy/Workers/browser checks. Database/browser integration is explicitly run using existing owned-database and browser helpers, not included in ordinary unit tests.

No backend application change was necessary. No project dependency, public publishing endpoint, notification/reminder implementation or existing feature migration was added. Experimental scripts and private recovery/evidence files are preserved.

## Proxy contract

Only `GET /api/events/stream` gets streaming behavior. `Last-Event-ID` is accepted only with the bounded backend cursor syntax and safe-integer sequence; identity and retained-history authorization remain backend responsibilities. Ordinary REST continues to use its existing 70-second signal, manual redirects and one-attempt mutation behavior.

The SSE upstream header deadline is 70 seconds. It is cleared immediately after receiving upstream headers; it does not remain attached as a streaming body lifetime limit. The client uses a 75-second header deadline and 45-second no-byte watchdog, reset by the existing 15-second heartbeats. There is no fixed active-stream lifetime.

The proxy forwards safe cookies, origins, trusted proxy identity and response ownership headers through the existing allowlists. It does not accept a caller-selected upstream. Production binding checks and preview isolation are unchanged. Responses retain private no-store/CDN no-store headers and manual redirect/cookie validation. Successful SSE responses require `text/event-stream`.

Relay uses one pending upstream read, no full-body buffering and a zero-prefetch readable queue. A single incoming relay chunk is bounded to 81,920 bytes; excess fails closed. Request cancellation and downstream reader cancellation call an idempotent teardown, aborting upstream fetch **before** waiting for reader cancellation. EOF/error clears timers/listeners and closes the upstream. Ordinary REST response processing is unchanged.

Request-disconnect delivery depends on Workers runtime compatibility. The explicit flag avoids relying only on a newer compatibility-date default. See Cloudflare's [Request.signal cancellation documentation](https://developers.cloudflare.com/changelog/post/2025-05-22-handle-request-cancellation/). This is a source configuration change, not a hosted activation or proof of edge teardown.

## Phase 6.3 consumer contract

`RealtimeService` is root-injectable but has **no initializer**. `REALTIME_ENABLED` is an injection token whose default factory returns `false`. No existing component or application configuration overrides it. Enabling the backend alone, injecting the service alone or registering while disabled does not activate SSE.

Future integration must explicitly enable the frontend provider and register only while the authenticated view is alive:

```ts
const unregister = realtime.register({
  key: 'unique-view-instance',
  resources: ['goals'],
  reconcile: async (signal) => {
    // GET authoritative state; honour signal and the captured auth generation
    // before applying any result to private state.
  },
  invalidate: async (events, signal) => {
    // Coalesce invalidations into guarded authoritative GET refreshes.
    // Resolve only once those refreshes have been handled successfully.
  },
});
// Call unregister when the view is destroyed.
```

Hooks are read-only reconciliation work, never business commands. They must honour their AbortSignal and captured authentication context, including after every await. An aborted promise cannot undo a callback that ignores cancellation; never apply stale private results. Consumer keys must be unique; at most 16 consumers are accepted. Registrations from old authentication generations are discarded and never adopted by a new account.

The transport follows the Phase 6.2.A `ready`, `invalidated`, `resync-required` and HTTP protocol. It verifies response user/session/workspace ownership headers before reading events. No CSRF token or periodic authentication probe is fetched by this transport. Streaming does not extend server session lifetime.

- A first connection's `ready.resync=true` causes authoritative REST reconciliation. Incoming invalidations are parsed concurrently, coalesced by aggregate and held in a bounded pending map while reconciliation completes. Their highest cursor is acknowledged only after successful handling.
- Reconnect sends the last successfully acknowledged cursor; replay IDs may repeat. Cursor, epoch, sequence, registered type and schema version are checked. Duplicate suppression holds at most 256 IDs. A failed consumer never acknowledges its unhandled batch.
- A 409, live resync request, malformed frame, sequence discontinuity or unsupported protocol clears replay state and requires a fresh authoritative reconciliation under bounded recovery. EOF is transport loss, not application success.
- Parser accepts split multibyte UTF-8, CR/LF boundaries, comments and multiline data. Partial EOF/malformed encoding is rejected. Frames are bounded to 16 KiB, incoming chunks to 80 KiB and decoding slices to 4 KiB. At most 25 pending invalidations plus one in-flight batch are retained; overflow aborts and requires reconciliation. Consumer work has a ten-second cancellation deadline.
- Cursors and event DTOs remain memory-only, scoped to account/workspace/session/generation. A reload starts with a fresh authoritative snapshot. They are not shared through storage or BroadcastChannel.

## Coordination and recovery

Visible tabs reuse `visibleSyncLeader` with a user/workspace key. Web Locks provides preferred exclusive leadership. Hiding, page departure, auth transition, unregistering the last consumer and destruction abort the connection and release ownership. Followers load their own private state and receive only safe resource invalidations, never event payloads, aggregate IDs, credentials, session cookies or cursors. Messages from other scopes are ignored.

Without Web Locks, the optional best-effort storage lease lasts 12 seconds, renews every four seconds and verifies contested ownership after a small jitter. Local storage contains only an ownership nonce and expiry under a scoped key. Storage failures fall back to bounded per-tab behavior; database-backed two-session/global admission remains authoritative. A storage lease is not a strict distributed lock, so brief contention remains possible. Without BroadcastChannel, followers retain bounded reconciliation instead of adopting another tab's state.

The existing `SyncRecovery` owns cooldown/backoff state. Event-rate keys include user and workspace; same-scope tabs share cooldowns. Existing transport/IP cooldown semantics remain applicable. Server Retry-After numeric/date values are respected, normal jittered backoff is at most 60 seconds, and three unsuccessful connect attempts impose an additional 60-second scoped cooldown. Success resets the burst only after a stable 30-second connection, not every ready frame. 401/403 stops reconnects and invalidates the current frontend authentication generation once. No business mutation is automatically retried.

Visible registered consumers use one coalesced fallback reconciliation timer per connection, every 60 seconds when no foreground stream is available or the tab is a follower. Cooldowns and visibility gate these reads. At zero consumers all timers, channels, locks, replay state and callbacks are disposed. This fallback is not a migration of any existing feature poller.

## Verification and measurements

The isolated integration fixture uses freshly reserved synthetic databases, actual verified application accounts/session cookies and the Phase 6.2.A publisher. Browser authentication presentation is a synthetic facade; backend authentication/authorization is real. Chromium executes the Angular service and actual SyncRecovery/Web Locks/BroadcastChannel. Visibility is controlled explicitly for repeatable handoff; this is not a full application-shell or provider regression campaign.

Local Workers tests use the installed pinned workerd compatibility date, explicit request-signal flag and fixed loopback mapping. They do not contact synthetic-looking public hostnames. Adapter-based proxy tests and native Workers HTTP tests must be distinguished. No successful Phase 6.2.A suite, hosted feasibility experiment or long workload was repeated.

| Check                                           | Result                      | Evidence                                                                                                                                                                                                                                                                                                   |
| ----------------------------------------------- | --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| New client/parser/proxy/recovery unit cases     | PASS — 18/18                | Incremental UTF-8, malformed/oversized frames, coalesced first reconciliation, successful-only cursor advancement, replay/deduplication, gaps, 401/403, Retry-After, three-attempt bursts, bounded backlog, default-off and scoped real SyncRecovery broadcasts.                                           |
| Existing affected auth/proxy regression results | PASS — 21/21                | Nine existing auth/recovery cases and existing REST/Workers proxy checks passed in the initial combined run. Accepted successful evidence was reused.                                                                                                                                                      |
| Actual Angular/browser coordination cases       | PASS — 3/3                  | Web Locks leader/follower handoff; no-lock lease fallback, cursor forwarding, separate synthetic accounts and native cancellation; default-off registration and generation disposal. Actual backend cookies and authorization were used; auth presentation was synthetic.                                  |
| Workers body beyond 70/75 seconds               | PASS for transport lifetime | First frame 695 ms; last frame 75,712 ms; six chunks. This measurement used actual workerd and the owned backend through a Node outbound adapter. The original compound test failed its separate cancellation assertion; the streaming observation is not a cancellation pass.                             |
| Browser/Node proxy cleanup                      | PASS                        | Latest integrated browser run: visibility/lock handoff 178 ms, tab closure 40 ms, native reader cancellation 33 ms, fetch abort 26 ms. These are loopback timings, not hosted edge evidence.                                                                                                               |
| Native Workers HTTP reader cancellation         | **FAIL — blocker**          | Both Miniflare's normal entrance and a direct loopback workerd socket failed to release the actual backend subscription within five seconds. The threshold was not increased or skipped.                                                                                                                   |
| Native Workers HTTP fetch abort                 | **FAIL — blocker**          | Also failed the five-second backend release check on the direct workerd socket, with the request-signal flag enabled. Windows workerd reported disconnected `WSASend` errors.                                                                                                                              |
| Angular compiler and production build           | PASS                        | The new opt-in files were compiled explicitly with Angular's compiler because they are intentionally unreachable from the default application bundle. One frontend production build passed (14.126 seconds). Backend implementation/build evidence from Phase 6.2.A was reused; no backend source changed. |
| Changed-scope quality                           | PASS                        | ESLint, formatting and whitespace checks; see final report.                                                                                                                                                                                                                                                |
| Hosted edge teardown / memory                   | UNVERIFIED                  | No hosted request or deployment was authorized or performed. Local JS queue limits cannot establish edge backpressure, memory or per-hop cancellation.                                                                                                                                                     |

The five-second Workers cancellation regression remains an explicit failing database integration assertion in `test/realtime/transport.integration.cjs`; it was not converted to a pass, disabled or hidden as a TODO. Each failed scenario is cleaned up by explicit logout of only its own synthetic account, and that forced cleanup is never counted as cancellation success. It is deliberately separate from the long streaming criterion so failures do not contaminate later browser tests.

The original integration instrumentation did not observe the incoming Workers request-abort handler completing before forced synthetic cleanup. The focused follow-up below further localizes this boundary without establishing an exact runtime/OS defect. Direct JavaScript adapter cancellation and browser/Node proxy cancellation pass, while the actual pinned Windows Workers boundary does not. Do not activate this foundation based only on the passing adapter cases or claim Phase 6.1.B's hosted failure is fixed.

Initial fixture failures were corrected: a worker module outside its Miniflare root, a frozen command-test clock conflicting with MongoDB's real TTL clock during a long stream, and an isolation assertion sampling before first reconciliation settled. A stuck failed test process was stopped only after identifying the owned child; its isolated database runner performed cleanup. Existing application processes were preserved. Additional cancellation attempts were bounded isolated test runs, never retries of hosted or business mutations.

Two attempted relay variants (a demand-only four-second liveness comment and a waitUntil lifetime hook) did not fix the native Workers failure and were removed. The final source keeps the accepted 15-second upstream heartbeat cadence, no extra relay heartbeat, a simple bounded reader and explicit abort-before-cancel teardown. No dependency/runtime upgrade, new cancellation endpoint or hosting change was introduced to force a passing result.

## Focused cancellation investigation — owner review

Added only `phd-quest-frontend/test/realtime/cancellation-diagnostic.cjs` and this documentation update. **No application correction was applied:** evidence does not support another relay change. The proxy, compatibility settings, successful frontend/backend implementation and original failing integration assertions remain unchanged by this follow-up.

The standalone reproduction uses Node 24.22.3, Miniflare 4.20260730.0 and workerd 1.20260730.1 (compatibility date `2026-07-30`, `enable_request_signal` enabled). A synthetic loopback HTTP upstream sends one SSE frame and then stays quiet. There is no database, account, application bootstrap, broker, periodic write or hosted dependency. Native tests address a direct workerd loopback socket, without the Node outbound-service adapter.

Worker stdout/stderr instrumentation records incoming request signals, downstream cancellation callbacks, upstream controller abort and reader cancellation. Node records client actions and upstream response/TCP closure. Explicit forced cleanup is marked separately and excluded from success. All clocks are on the same local machine; these are local observations, not hosted timing guarantees.

| Controlled observation                                      | Result                                      | Evidence                                                                                                                                                                                                                                                                                                |
| ----------------------------------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Native upstream response, no application relay              | FAIL for both reader.cancel and fetch abort | Neither case closed upstream within five seconds. This independently reproduces the failure before custom relay logic.                                                                                                                                                                                  |
| Current application relay, synthetic upstream               | FAIL for both reader.cancel and fetch abort | No incoming request-abort or downstream cancellation callback was recorded before forced cleanup. Reader/controller teardown appeared only after the upstream was explicitly destroyed.                                                                                                                 |
| Raw Node HTTP client socket destruction → native Workers    | FAIL at the same boundary                   | Client TCP closure was recorded at +3 ms; no Workers incoming abort and no upstream closure followed before forced cleanup at approximately +6.2 s. The pass threshold remained five seconds; the initial counted-wait diagnostic's scheduling drift was subsequently replaced by an absolute deadline. |
| Explicitly deliver an incoming abort to the unchanged relay | PASS — positive control                     | A test-only signal was delivered at +246 ms; upstream controller abort followed at +246 ms, reader cancellation at +247 ms and response/TCP closure at +249 ms. Delivery-to-close was approximately **3 ms**. Reader cancellation resolved.                                                             |
| Linux/WSL/Docker comparison                                 | UNVERIFIED — unavailable                    | WSL enumeration completed with no installed distribution listed. Docker's daemon was stopped/unavailable. No distribution, image, dependency or runtime was installed, downloaded or started.                                                                                                           |

The first attempted timer-only native positive control did not run after returning the native response, so it is **not evidence of an outbound abort failure**. The corrected positive control keeps only that diagnostic timer alive with `ctx.waitUntil` and delivers a local signal to the unchanged relay. This test-only mechanism is not an application cancellation endpoint, an added relay lifetime hook or a keep-alive, and makes no claim about real client-disconnect delivery.

**Localized cause:** cancellation is lost/not delivered between client disconnection and the incoming Workers request/downstream stream callbacks in the installed Windows runtime path. It is not an authentication, MongoDB or business-state dependency: none exists in the reproduction. A native response without the custom relay also fails, while the existing teardown promptly closes upstream when a cancellation signal is delivered. The precise distinction between a workerd/Miniflare implementation issue and Windows networking remains unresolved; there is no evidence-supported application-only fix under the present constraints.

Sanitized evidence is retained in the frontend's ignored `.artifacts/realtime/cancellation-diagnostic.json`, `cancellation-boundary.json` and `cancellation-control.json`. These files contain synthetic IDs, stages, timestamps and version information, not credentials. They were not overwritten by the follow-up controls. Future diagnostic runs create uniquely named files with exclusive creation. The helper's final version exits nonzero for failed criteria; it does not replace or weaken the existing integration assertions.

From the frontend directory, using the already installed Node 24 runtime:

```text
node test/realtime/cancellation-diagnostic.cjs             # bounded native/relay reader+abort matrix
node test/realtime/cancellation-diagnostic.cjs --boundary  # raw client socket and missing callback boundary
node test/realtime/cancellation-diagnostic.cjs --control   # explicit signal delivery; positive control only
```

Changed diagnostic ESLint and formatting passed. Existing successful unit/browser/build evidence was reused. No application build, long streaming test, authentication/database integration suite or hosted experiment was repeated in this follow-up because no application source changed. Existing failing five-second assertions remain failing and acceptance stays blocked.

**Recommended next decision:** compare the same reproduction and pinned runtime on an already available supported Linux environment once available. If no such environment exists, obtain approval before installing/downloading a runtime or changing its version. Alternatively, a separately authorized isolated hosted trace can determine whether the same missing-disconnect boundary exists on Cloudflare; current findings do not authorize that execution. Do not add a cancellation endpoint, shorter artificial heartbeat, relaxed timeout or platform upgrade as an unproven workaround.

**Help & Guide impact:** reassessed; none. This is disabled transport diagnostics with no user-facing behavior change. This document is the update; no real-time availability claim was added to the guide. No commit, push, deployment, production access or later phase was performed.

## Remaining rollout gates

### Initial Linux comparison readiness — 26 December 2026 (historical)

Owner authorization covers an isolated temporary Linux comparison with the same Node 24.22.3, Miniflare 4.20260730.0, workerd 1.20260730.1, compatibility date and request-signal flag. Downloads require separate approval; existing containers, Windows dependencies and all data/recovery volumes must remain untouched.

**BLOCKED / UNEXECUTED at the initial check:** Docker's active `desktop-linux` endpoint was unavailable (`dockerDesktopLinuxEngine` named pipe not found), including checks outside the filesystem sandbox and a later readiness recheck. The initial restricted CLI also could not read its local configuration; using the unrestricted CLI resolved configuration access but did not make the engine reachable. This was an environment-readiness failure, not a Linux cancellation result. The owner subsequently started the engine, enabling the completed comparison below.

During that initial readiness attempt, local image inventory, Linux version parity, the cancellation matrix and conditional authenticated integration regressions could not be executed. No image or package was downloaded and no container, network or volume was created, mounted, modified or removed at that point. The existing Windows installation contains the Windows workerd binary only, so Linux binary availability needed checking in cached images before deciding whether downloads were required.

The planned next action was to confirm the owner-started engine, inspect cached images without pulling, validate version parity offline and copy only public diagnostic/proxy/runtime files into a temporary container without private mounts. Required downloads remained separately gated, and synthetic authenticated cancellation regressions were conditional on a passing Linux matrix. Those gates were followed below.

Application code, dependencies, lockfiles, existing evidence and failing regressions were unchanged by that readiness attempt. No builds or tests were repeated. **Help & Guide impact:** none. Linux behavior was unverified until the subsequent execution below.

### Linux comparison completed — 26 December 2026

Run `linux-257ea2d5`. Docker Desktop 4.63.0 / Engine 29.2.1 supplied Linux/amd64, kernel `6.12.72-linuxkit`. Cached frontend image `e43bab4ff712` supplied **Node 24.22.3 and glibc 2.36**; neither it nor the two other cached project images contained Miniflare/workerd. No reusable frontend dependency volume was found.

The owner explicitly approved temporary pinned dependency downloads after this inventory. No image was pulled. A separate disposable installer used a pruned copy of the existing project lockfile, preserving the current Sharp 0.35.5, Undici 7.30.1 and ws 8.23.0 overrides. It installed 26 packages from the public npm registry with lifecycle scripts, audit and funding requests disabled. The original package/lock files and Windows node_modules were not changed. A public dependency tar preserves Linux executable modes for the offline runner; no credential or private workspace directory was copied.

**Parity PASS:** Node `24.22.3`, Miniflare `4.20260730.0`, workerd `1.20260730.1`, compatibility date `2026-07-30`, `enable_request_signal`. The existing diagnostic, application relay and runtime helper were byte-for-byte fingerprint checked against the Windows source before execution. The runner used `--network none`, no mounts, no published ports, a 1 GiB memory limit, two CPUs, dropped capabilities and `no-new-privileges`. All HTTP traffic stayed on loopback inside that container. Installation was a separate phase; no registry access was possible during measurement.

| Case                                | Windows evidence | Linux result | Linux observation                                                     |
| ----------------------------------- | ---------------- | ------------ | --------------------------------------------------------------------- |
| Native pass-through — reader.cancel | FAIL             | **FAIL**     | No upstream closure within five seconds; forced cleanup at +5,013 ms. |
| Native pass-through — fetch abort   | FAIL             | **FAIL**     | No upstream closure within five seconds; forced cleanup at +5,024 ms. |
| Application relay — reader.cancel   | FAIL             | **FAIL**     | No upstream closure within five seconds; forced cleanup at +5,024 ms. |
| Application relay — fetch abort     | FAIL             | **FAIL**     | No upstream closure within five seconds; forced cleanup at +5,019 ms. |

No incoming Workers request-abort event or downstream cancellation callback was recorded before forced cleanup in any Linux case. In relay cases, controller abort/reader cancellation appeared only after forced destruction of the synthetic upstream, matching the Windows pattern. The reported +5,013–5,024 ms values are **forced cleanup, not successful cancellation latency**. `cleanupMs` remains null for every case. The unchanged diagnostic exited **1**, with no overall runner timeout; this was a completed failing comparison, not startup failure.

**Conclusion:** this is not a Windows-only reproduction. Changing operating system alone did not restore cancellation. The shared pinned Miniflare/workerd/native-HTTP boundary remains implicated; exact internal causation and behavior on hosted Cloudflare are still unproven. Native pass-through failure continues to rule out the custom relay as the sole explanation. No speculative application change, shorter heartbeat, new cancellation endpoint or relaxed threshold was introduced.

The conditional authenticated Linux integration regressions were **not executed**, because the prerequisite Linux matrix failed. Existing assertions were preserved. No database container, database connection, long streaming test, full suite or application build was run for this comparison.

Sanitized results are preserved in the frontend's ignored directory:

```text
.artifacts/realtime/linux-257ea2d5/
  preparation.json
  fingerprints.json
  container-evidence.json
  linux-run-status.json
  linux-evidence/cancellation-diagnostic-09d1dda5.json
```

The matrix evidence SHA-256 is `b8ccc416d60075fee0a1da4ce24e5dddd283a7588577560d00f98d011e5ae164`. Source and project-lock fingerprints matched again after execution. The public dependency tar remains ignored for reproducibility; existing Windows and recovery evidence was preserved.

All containers created for version probes, installation and execution were removed by exact temporary identity/labels. Final inventory found no remaining `phdq.scope=f6-cancel-linux` containers. No existing container was started, stopped or modified; no private artifacts, credentials, recovery directories or research database volumes were mounted. No project dependency, lockfile, Windows node_modules, application implementation or production configuration changed.

**Remaining options for owner review:** inspect the common pinned runtime's request/response cancellation behavior with the minimal reproduction; separately approve a bounded newer-runtime A/B diagnostic, without upgrading application dependencies; or separately approve an isolated hosted Cloudflare trace to distinguish the local runtime boundary from actual edge behavior. None was executed here. Linux comparison alone does not unblock acceptance, and no later phase may start automatically.

**Help & Guide impact:** none; this is disabled transport verification with no user-facing change. Only this report and ignored operational preparation/evidence were updated. No commit, push, deployment or production access occurred.

### Runtime compatibility review — 26 December 2026

Only official documentation, tagged upstream source, release/package metadata and issue discussions were read. No application source, dependency, lockfile, runtime installation or existing assertion was changed. Public source/metadata requests are distinct from downloading the candidate executable, which remains gated.

**Confirmed and source-supported findings:**

- Cloudflare documents incoming client-disconnect signals with `enable_request_signal` for earlier compatibility dates, and separately controls implicit signal forwarding with `request_signal_passthrough`. The current proxy supplies an explicit controller signal; changing the passthrough flag is not an established fix. The documentation does not promise a five-second notification deadline. [Request API](https://developers.cloudflare.com/workers/runtime-apis/request/), [compatibility flags](https://developers.cloudflare.com/workers/configuration/compatibility-flags/#enable-requestsignal).
- Issue **#6832** reports lost JavaScript stream cancellation after `1.20260619.1`; the author still observed incoming request signals with the flag enabled. Therefore it is relevant to our missing downstream callback, but does **not** fully explain our native pass-through/missing-signal observations. Its quiet-stream discussion also distinguishes abrupt socket teardown from gentler teardown that the old KJ HTTP server may not promptly notice. Our traces do not establish the exact on-wire FIN/RST sequence. [Upstream issue #6832](https://github.com/cloudflare/workerd/issues/6832).
- Inspection of the **pinned** `standard.c++` finds a `DrainingReader`/`pumpToImpl` path with reader cancellation in the exception path; dropping a quiet pending pump does not provide the same source-cancellation behavior. The pinned entrypoint also conditions incoming signal dispatch on `proxyTask` and `loggedExceptionEarlier`, and marks handler exceptions before reporting them. These paths support the diagnosis but are not a complete causal trace of our process. [Pinned stream pump, around lines 3353–3411](https://github.com/cloudflare/workerd/blob/v1.20260730.1/src/workerd/api/streams/standard.c%2B%2B#L3353), [pinned entrypoint, around lines 426 and 490](https://github.com/cloudflare/workerd/blob/v1.20260730.1/src/workerd/io/worker-entrypoint.c%2B%2B#L426).
- Cloudflare merged **#7600**, fixing #6832, on October 14 at commit `e775a962faf4d496814b9d10ecb22ccaf79a4f1a`. The implementation restores best-effort source cancellation when the pump is dropped; teardown/context-lifetime qualifications remain important. The earlier proposed PR #6833 was superseded, not itself the merged fix. [Merged fix #7600](https://github.com/cloudflare/workerd/pull/7600), [superseded proposal #6833](https://github.com/cloudflare/workerd/pull/6833).
- Issue **#8437** concerns a different Durable Object/RPC reproduction. Its later source analysis links body-pump failures and suppressed incoming signals; the author reports improved local behavior through `1.20261014.1`–`1.20261016.1`, correlating with a native HTTP server rewrite. This is evidence for a comparison candidate, not proof our quiet SSE test or hosted Pages path is fixed. The report itself warns native and production ingress behavior can differ. [Issue #8437, later analysis](https://github.com/cloudflare/workerd/issues/8437).
- The actual HTTP rewrite is confirmed in commit `c7094b7f2cfc5b167a475452419b0d9c238a32c1`: the standalone server moved from KJ HTTP to the Rust/Hyper front end. A different native front end can change disconnect detection independently of the JavaScript compatibility date. [Server rewrite](https://github.com/cloudflare/workerd/commit/c7094b7f2cfc5b167a475452419b0d9c238a32c1).

**What remains a hypothesis:** the combined old HTTP disconnect detection and stream/entrypoint behavior is a plausible explanation of the cross-platform failures, but no single internal defect has been conclusively attributed to all four PhD Quest cases. Upstream fixes and current hosted documentation are not evidence that our deployed proxy passes. No application workaround is justified by this review.

#### One candidate — source-review proposal

Candidate: stable **workerd `1.20261016.1`**, published October 16 with `prerelease=false`. GitHub ancestry checks confirm that the release contains both the merged stream fix and the HTTP rewrite. [Release](https://github.com/cloudflare/workerd/releases/tag/v1.20261016.1), [fix ancestry](https://api.github.com/repos/cloudflare/workerd/compare/e775a962faf4d496814b9d10ecb22ccaf79a4f1a...v1.20261016.1), [server ancestry](https://api.github.com/repos/cloudflare/workerd/compare/c7094b7f2cfc5b167a475452419b0d9c238a32c1...v1.20261016.1).

The comparison will **retain Miniflare 4.20260730.0 and the workerd JavaScript wrapper 1.20260730.1**. The latter exports the original `2026-07-30` compatibility date used by the unchanged diagnostic. Only the actual Linux executable will be selected from `@cloudflare/workerd-linux-64@1.20261016.1`, using Miniflare's existing `MINIFLARE_WORKERD_PATH` override. This avoids silently advancing the compatibility date or changing the client/relay/test source. The override is confirmed in the version-tagged [Miniflare runtime source, line 111](https://github.com/cloudflare/workers-sdk/blob/miniflare%404.20260730.0/packages/miniflare/src/runtime/index.ts#L111).

This is one **binary-only runtime candidate**, not a proposed application dependency upgrade. The diagnostic's `versions.workerd` field will continue to describe its unchanged wrapper. Separate preflight evidence must identify the candidate platform package, archive integrity and actual executable `--version`; the wrapper field must not be misrepresented as the running executable version. Startup/configuration compatibility with the older Miniflare is an execution gate, not yet a proven result.

Required download: one official Linux/x64 package archive, approximately **139.6 MB unpacked**, with registry integrity `sha512-ptNntkDYXCzkE1RfsRlSI2yjjtgjr0hOpC7wwaSoZ1s+z0zcHZ8jGcgnvaIP0MO95VjcqAg5T7EUCz2he5usfg==`. [Official platform-package metadata](https://registry.npmjs.org/@cloudflare%2fworkerd-linux-64/1.20261016.1). The cached Node 24.22.3 image and preserved baseline dependency tar will be reused; no image pull or baseline dependency installation is required.

After approval, install the candidate only in a disposable environment, then run offline with no host mounts or published ports. Verify diagnostic/relay fingerprints, Node, compatibility date, flag and actual binary selection before the **single four-case matrix**. Keep the five-second threshold and existing forced-cleanup exclusion. If startup is incompatible or any case fails, preserve evidence, remove owned containers and stop without trying another version. Only a fully passing matrix permits the affected authenticated cancellation regressions where feasible; no long stream or successful suite is to be repeated. Additional missing prerequisites must be reported rather than silently downloaded or treated as passed.

**Historical status at source review:** candidate download was not yet approved or executed. The owner subsequently authorized the single candidate and bounded comparison recorded below. The previously recorded pinned Windows/Linux failures remain the baseline. **Help & Guide impact:** none; this is disabled transport diagnostics, with this technical report as the documentation update.

### Initial approved binary comparison — historical startup block, 26 December 2026

Run `runtime-11be0c1b`. The owner approved only `@cloudflare/workerd-linux-64@1.20261016.1`, the existing binary override and one unchanged four-case diagnostic. No second candidate was downloaded. The initial container HTTPS transfer aborted after 3,604,480 bytes; its partial archive was preserved. One bounded host retrieval of the **same approved archive** completed at 41,799,757 bytes. Its SHA-512 matched the previously pinned official integrity exactly, and integrity was checked again inside the offline runner before extraction.

The cached image and preserved public Linux dependency tar supplied Node `24.22.3`, Miniflare `4.20260730.0`, workerd **wrapper** `1.20260730.1` and glibc `2.36`. The compatibility date remained `2026-07-30`, with `enable_request_signal`; diagnostic, relay and runtime-helper SHA-256 fingerprints matched the approved plan. No baseline dependency was installed again. The candidate package metadata was `1.20261016.1`; its actual executable returned **`workerd 2026-10-16`**, exit 0. Executable SHA-256: `a52e5ac6225138e47bfbe83107df871376a53d855a2430b6127980be1115c29e`. `MINIFLARE_WORKERD_PATH` selected that executable; the wrapper's old version/date were deliberately retained and are not presented as the executable version.

The measurement container had `--network none`, no mounts or published ports, a 1 GiB memory limit, two CPUs, dropped capabilities and `no-new-privileges`. Only public diagnostic/proxy/runtime files, dependencies, the approved candidate archive and the public comparison plan were copied. No private configuration, database, credential or recovery volume was accessible.

| Gate or case                                        | Result             | Evidence                                                                                                 |
| --------------------------------------------------- | ------------------ | -------------------------------------------------------------------------------------------------------- |
| Official archive integrity and metadata             | PASS               | Exact pinned SHA-512, matching package name/version; verified on host and in Linux.                      |
| Actual candidate executable version                 | PASS               | `workerd 2026-10-16`, exit 0; separate binary fingerprint retained.                                      |
| Preserved versions, source and offline isolation    | PASS               | Original Node, Miniflare, wrapper, compatibility date, flag, diagnostic and five-second threshold.       |
| Miniflare/candidate runtime startup                 | **FAIL — blocker** | `service internet: TLS configuration: unexpected error: No CA certificates were loaded from the system`. |
| Native reader cancellation / fetch abort            | **UNEXECUTED**     | Runtime could not start; no cancellation latency or pass/fail measurement exists.                        |
| Application relay reader cancellation / fetch abort | **UNEXECUTED**     | Same startup gate; no scenario was reached.                                                              |
| Affected authenticated cancellation regressions     | **UNEXECUTED**     | Required all-four-pass prerequisite was not met.                                                         |

One diagnostic process was started. After emitting the startup error it remained pending until the pre-existing-style bounded runner deadline of 45 seconds terminated it (`ETIMEDOUT`, `SIGTERM`); the container exited 1 without OOM. This process deadline is **not** a relaxation of the five-second cancellation criterion. The raw runner's `matrix: FAIL` field describes the failed child-process invocation; `execution-summary.json` explicitly classifies the actual matrix as **UNEXECUTED / STARTUP_BLOCKED**. It must not be counted as four new cancellation failures or successes.

**Observed boundary:** the candidate executable itself runs, but cannot initialize the old Miniflare-generated native service's TLS configuration in the preserved container environment. The error does not establish whether certificate availability, loading behavior or configuration compatibility is the underlying cause; no further environment changes or speculative diagnosis were attempted after the stop gate. No certificates were installed, compatibility settings changed, dependency upgraded, assertion weakened or alternative runtime tried. Existing pinned-runtime failures remain unresolved. A further comparison requires owner review of this prerequisite and explicit approval for any narrowly defined environment/configuration adjustment; an application upgrade is not justified by this result.

Sanitized evidence and the approved archive are retained in the frontend's ignored `.artifacts/realtime/runtime-11be0c1b/`: `comparison-plan.json`, `comparison-attempt.json`, `comparison-result.json`, `execution-summary.json`, `container-evidence.json`, `container-stdout.txt` and `container-stderr.txt`. The partial first transfer and completed archive have distinct names; prior Windows/Linux evidence was not overwritten. Both exact investigation-owned containers were removed after evidence capture, and no container with this run label remains. Existing containers, application processes, dependencies, lockfiles, data and recovery artifacts were preserved.

No authenticated database check, successful suite, long stream, build, hosted request, production access, commit or push was performed. **Help & Guide impact:** none; the foundation remains disabled with no user-facing behavior change. This report is the documentation update. **Phase 6.2.B remains blocked and stops for owner review.**

### TLS prerequisite correction and completed candidate matrix — 26 December 2026

Run `tls-correction-7c2e9a10`, separately approved by the owner. The prior archive, cached image and baseline dependency tar were reused without downloads or package installation. The initial offline inspection found Debian 12 (bookworm) with **no system CA store**: `/etc/ssl/certs`, `/etc/ssl/certs/ca-certificates.crt`, `/usr/lib/ssl/cert.pem`, `/usr/lib/ssl/certs`, `/etc/ca-certificates.conf` and the distribution/local CA directories were absent. `ca-certificates` was not installed; neither OpenSSL nor libssl3 was installed. Node still supplied 118 built-in trusted roots.

The candidate's tagged [TLS implementation, `client_config` around lines 263–275](https://github.com/cloudflare/workerd/blob/v1.20261016.1/src/rust/cxx/kj-hyper/tls.rs#L263) constructs a `rustls_platform_verifier` when `trust_browser_cas` is enabled. Its source explicitly describes platform-store verification; the preserved Miniflare configuration enables `trustBrowserCas` for the native internet service. This explains why even an HTTP-only fixture must initialize a usable trust store. The missing-store diagnosis was confirmed operationally by startup after the single correction below, without changing Miniflare's generated TLS policy.

**Correction:** only inside the disposable container, export the cached Node `24.22.3` runtime's unmodified `tls.rootCertificates` into `/etc/ssl/certs/ca-certificates.crt`, set mode 0644 and supply `SSL_CERT_FILE` pointing to that bundle. All 118 certificates parsed as CA certificates. Bundle SHA-256: `15783a17671365196e5e4ba6ddea3132df72538fef70be91bbd91f45c85c170f`. These are existing Node-trusted public roots, not arbitrary/generated certificates. No insecure flag, verification bypass, custom proxy certificate or application trust-policy change was used. The authorized distribution-package installation was unnecessary.

Node `24.22.3`, Miniflare `4.20260730.0`, wrapper `1.20260730.1`, candidate executable `1.20261016.1` (`workerd 2026-10-16`), compatibility date `2026-07-30`, `enable_request_signal`, diagnostic/relay/runtime-helper fingerprints and the five-second threshold were preserved. The archive integrity and candidate binary SHA-256 matched the prior approved run. `MINIFLARE_WORKERD_PATH` selected the candidate. The container remained offline with no mounts or published ports, the same cached image, 1 GiB memory/two CPUs, dropped capabilities and `no-new-privileges`.

| Check                                                          | Result         | Observation                                                           |
| -------------------------------------------------------------- | -------------- | --------------------------------------------------------------------- |
| Candidate startup with corrected trust store                   | PASS           | Synthetic native HTTP readiness response; 307 ms, clean disposal.     |
| Pinned-runtime startup control with identical CA configuration | PASS           | Original executable, same fixture and bundle; 203 ms, clean disposal. |
| Candidate native pass-through — reader.cancel                  | **FAIL**       | `cleanupMs: null`; forced upstream closure at +5,007 ms.              |
| Candidate native pass-through — fetch abort                    | **FAIL**       | `cleanupMs: null`; forced upstream closure at +5,009 ms.              |
| Candidate application relay — reader.cancel                    | **FAIL**       | `cleanupMs: null`; forced upstream closure at +5,004 ms.              |
| Candidate application relay — fetch abort                      | **FAIL**       | `cleanupMs: null`; forced upstream closure at +5,023 ms.              |
| Affected authenticated cancellation regressions                | **UNEXECUTED** | All-four-pass prerequisite failed; no database was contacted.         |

The unchanged four-case matrix ran **once**, completed and exited 1, without startup or overall runner timeout. No incoming Workers request-abort signal or downstream cancellation callback appeared before forced cleanup. Relay controller abort and reader cancellation occurred only after forced destruction of the synthetic upstream. Forced-close times above are **not successful cancellation latency**. Existing assertions and forced-cleanup exclusions were unchanged.

**Comparison validity:** the CA bundle and `SSL_CERT_FILE` are the documented environment difference from the original baseline. Both candidate and pinned startup were checked under that same correction. The cancellation fixture uses only plain HTTP on loopback, so its measured traffic does not exercise certificate verification. The control establishes startup compatibility only; it is not a repeated pinned cancellation matrix or proof of full runtime equivalence. A further pinned cancellation control was not run after the candidate failed, respecting the stop gate. The result is sufficient to conclude that this candidate plus the authorized CA correction does not meet the target; it does not identify a single internal cancellation defect or predict hosted behavior.

Sanitized evidence is preserved in the frontend's ignored `.artifacts/realtime/tls-correction-7c2e9a10/`: `ca-before.json`, `tls-preparation.json`, both `startup-*.json` and `startup-process-*.json` receipts, `attempt-candidate.json`, `matrix-candidate.json`, `container-evidence.json`, `execution-summary.json` and `matrix-evidence/cancellation-diagnostic-*.json`. The matrix evidence SHA-256 is `cade96864f6f9a1fcc08dc7e492e073feef423d2f7d6abb2b8aa98a7e6927ce8`. Investigation-only helpers and the public tagged TLS source are retained there for reproducibility. Prior evidence was not overwritten. The exact investigation-owned container was stopped and removed after capture; no container with this run label remains. Existing containers, environments, databases, volumes and recovery artifacts were untouched.

**Remaining blocker / next decision:** TLS startup is resolved for this disposable comparison; native cancellation is still unresolved on both the pinned baseline and this one approved candidate. No further runtime, environment or application workaround was attempted. Any next investigation requires a separately approved, bounded scope; neither an application dependency upgrade nor Phase 6.2.B acceptance is justified by these results. No authenticated regression, long stream, successful suite, build, hosted request, production operation, commit, push or later-phase work was performed.

**Help & Guide impact:** none; this is disabled transport diagnostics with no user-facing behavior change. This document is the update. Stop for owner review.

This is a disabled foundation for owner review, not an activation. **Phase 6.2.B acceptance remains blocked by the native Workers five-second cancellation failure.** Do not declare it complete or start Phase 6.3 automatically. Resolution needs the separately approved bounded runtime comparison or infrastructure verification; no safety limit should be relaxed. After acceptance, Phase 6.3 must explicitly integrate transactional publication and guarded consumer GET refreshes feature by feature. End-to-end hosted edge cancellation and slow-client memory/backpressure remain mandatory pre-release checks. Native network/browser buffers and Cloudflare memory are outside the JavaScript queue bounds proved here.

Render Free may sleep or terminate streams; durable replay and fallback do not provide always-on hosting or punctual reminders. Hosting remains a Phase 6.5 decision. Notifications, scheduling, email, Web Push, production activation and database/recovery changes remain outside this phase.

**Help & Guide impact:** assessed. No user-facing guide claim was added: the transport is disabled and no existing feature uses it. This document is the technical integration update; user-facing real-time/recovery guidance belongs with the later enabled feature integrations. Existing backup and data semantics are unchanged.

All changes remain uncommitted. No push, hosted request, deployment, production operation or Phase 6.3 implementation is authorized by this report.
