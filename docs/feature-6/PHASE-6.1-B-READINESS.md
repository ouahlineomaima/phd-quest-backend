# Phase 6.1.B — hosted execution readiness

Execution follow-up: the owner subsequently approved activation and the bounded hosted sequence. See [actual results and shutdown status](PHASE-6.1-B-RESULTS.md). The readiness findings below describe the earlier preparation gate, not the current execution state.

25 December 2026. Run `dfc3be2a`. **STOP: activation approval gate.** No experiment endpoint was contacted, database connection opened, deployment made or activation flag changed during this review. No Phase A or packaging tests were repeated. Infrastructure setup/free quotas are owner-confirmed, not independently verified through provider APIs. Phase 6.2 remains excluded.

## Local findings

- PASS: exact run, database, temporary user/Atlas hostname, HTTPS Pages and Render origins; no remaining private configuration placeholders. Four distinct correctly formed keys match the Render/Pages exports. Full backend configuration guards were evaluated as pure validation in memory; persisted flags remain `F6_EXPERIMENT_ENABLED="false"` and `HOSTED_EXECUTION_APPROVED=false`.
- PASS: directory access is restricted to SYSTEM, the sandbox account and the owner's desktop account. Private files remain ignored. No private settings were printed.
- PASS: manifest publication, local experiment branch and cached origin experiment reference all pin `8f5004f320fbf1693b7ce9e8e1545d5e3cdb4f5a`. All 12 published files match the local files byte for byte. No remote fetch or deployed-revision lookup was performed in this review.
- PASS: seven-file Pages bundle, per-file SHA256, original proxy-source SHA256, compatibility date `2026-12-02`, generated worker/template correspondence and absence of private values in upload files. The ZIP has the same seven root files and matches the recorded checksum; checksum hex case is immaterial.
- UPDATED: the manifest now records the owner's Free-quota confirmation, actual Pages/Render origins, Pages account/project identity from the existing local Wrangler cache and Atlas cluster name from the approved profile. The previous manifest was preserved. Render workspace/service IDs, Atlas project ID, temporary Atlas CIDRs and actual remaining service-hour values still require owner entry. Do not invent IDs or infer deployed settings from local values.
- ACCEPTED LIMITATION: the owner explicitly accepts the temporary credential exposure risk and waives rotation for this isolated experiment. The waiver is recorded privately. Existing credentials, configuration and exports remain unchanged; no exposure-free or production-security claim is implied. Production isolation and all execution/cleanup limits remain unchanged.

Actual Render/Pages settings, deployed revision, provider permissions, owner marker and remaining hosted budgets are not independently verified by this offline review. The first approved readiness/metrics requests must verify observable run/boot identity and intact durable limits; discrepancies stop the run.

## Pages bindings and owner preparation

All seven bindings may be encrypted secrets. The worker receives them as strings through its environment; plaintext variables are not required. Cloudflare requires secrets to be set before the deployment using them: [Pages bindings/secrets](https://developers.cloudflare.com/pages/functions/bindings/#secrets).

If all bindings predate the latest successful deployment, their encryption alone requires no correction or redeployment. The owner has waived rotation, so no new deployment is required on that account. A binding added or changed after the latest deployment requires a new deployment of the unchanged verified package. Do not assume a previously deployed worker has picked up later settings. Preview origins remain rejected by the worker's exact-root-origin guard.

Owner actions, not performed by this review:

1. Preserve the existing private credentials/configuration and their matching exports. Do not regenerate keys or repeat the accepted checks. Keep both activation flags false. Keep private values out of chat, IDE selections, screenshots and shell arguments.
2. Fill the manifest's remaining `resourceIds.renderWorkspace`, `resourceIds.renderService`, `resourceIds.atlasProject` and `allowedAtlasCidrs`. Record `serviceHours.experimentAllocationHoursRemaining`, `serviceHours.renderWorkspaceFreeInstanceHoursRemaining` and `serviceHours.observedAt`. The planned 65–90-minute run must fit both remaining hour budgets within the existing three-hour allocation; general Free-quota confirmation alone does not prove actual service-hour headroom. Record the deployed Render commit privately. Validate targets against the existing run/profile; do not change names or namespace to accommodate a mismatch.
3. Preserve the existing matching temporary Render settings and seven encrypted Pages bindings. Atlas URI belongs only in Render. Keep `F6_EXPERIMENT_ENABLED=false` and auto-deploy OFF; no environment groups or production configuration.
4. Only if the latest Pages deployment predates any binding addition/change, redeploy the unchanged seven-file package once after final activation approval. Dashboard action: Workers & Pages → `phdq-f6-61b-dfc3be2a` → Create a new deployment → this temporary project's production environment → upload the verified frontend `.artifacts/feature-6-hosted/dfc3be2a/pages-direct-upload.zip` → Save and Deploy. This is unrelated to either application's production branch/project. If all bindings already predate the latest successful deployment, skip this step. If using Wrangler instead, use the owner's successful isolated command and explicit temporary project; do not inherit the canonical application's Wrangler configuration or repack files unnecessarily.

Stop before either activation flag is enabled. After explicit activation approval, the owner changes **only the temporary Render service** to `F6_EXPERIMENT_ENABLED=true` and deploys pinned commit `8f5004f320fbf1693b7ce9e8e1545d5e3cdb4f5a`. Its guarded store startup will create experimental collections/indexes only after matching the owner marker. Codex can then set the private local `HOSTED_EXECUTION_APPROVED` boolean to true for the existing runner. Pages has no separate execution-enable binding. Record activation time and the non-renewing durable deadline; restarts do not reset its limits.

## Optimized approved measurement order

| Stage | Procedure and decisive evidence |
| --- | --- |
| Baseline | One readiness and one metrics read through the temporary Pages origin. Check run/boot identity, remaining persistent budgets, empty/previously attempted scenario receipts and storage baseline. Prior attempts or expired limits stop execution; do not reset counters. |
| Transport and events | Warm 95-second A/B streams, at most two at once. Run `events` once (8 events); observe incremental frames beyond 75/90 seconds with target first event <2s and heartbeat gaps ≤20s. Disconnect A after a recorded ID and reconnect with that Last-Event-ID; verify next sequence and audience isolation. Preserve the B stream for the full long-transport observation. |
| Atlas and shared recovery | After the `events` receipt is complete, run `atlas` once (160 commits plus one intentional aborted attempt). Keep an actual subscription during the bounded ~80s workload where useful. Capture per-audience ordering, retries, abort exclusion, missed-signal catch-up, 24 in-memory recipient fan-out, command/pool metrics and before/after storage. Unsupported tier statistics remain UNVERIFIED; never broaden privileges. |
| Cancellation, cooldown and slow reader | Short separate reader.cancel, fetch-abort and real-tab-close cases; correlate edge/Render trace IDs and target subscriber/socket cleanup ≤5s. Use the one `cooldown` scenario and existing recovery UI: Retry-After 5, no early reconnect, at most three attempts. Run the existing `slow` runner once: reader paused 10s, source ceiling 8 MiB/45s, 64 KiB writer queue plus one frame and five-second drain timeout. Unobservable hop cancellation or edge buffering remains UNVERIFIED. |
| Sleep without SSE and catch-up | Run `schedule-idle` once, creating the live/obsolete +18-minute jobs. Close streams/tabs and all request loops. Observe provider logs/status only for 22 minutes; no metrics polling or keep-alive. Then one timed readiness request and bounded read-only recovery if cold-starting. Verify boot change when observable, one live receipt within 10s of readiness, obsolete suppression and one later read confirming no duplicate. If no sleep/restart occurs, say NOT OBSERVED/UNVERIFIED. |
| Sleep with SSE | One genuine idle-mode subscription for at most 22 minutes; no extra API calls, generated work or auto-reconnect. Observe sleep/disconnect/survival and compare with the no-stream baseline. At the end capture one readiness/metrics snapshot. Do not keep SSE running as an uptime workaround. |
| Finish | Capture final sanitized metrics and counters, close all streams and issue `stop` once if still admitted. Owner suspends the temporary service promptly; a harness stop does not suspend Render billing/instance-hour consumption. |

Use the existing browser page for stream/control actions and `runner.cjs <private-config-path> ready|metrics|slow` for its supported scenarios. Do not invoke either before approval. No automatic mutation retries or replay of durable scenario IDs after ambiguity. UI/browser automation can supply keys from the private file directly into memory without logging them. No new dependencies or measurement infrastructure are required.

## Budgets and ownership

| Limit | Binding rule |
| --- | --- |
| Function requests | Hard operator ceiling 200, including readiness, rejected requests and reconnects; target ≤60. Edge counters are per isolate, not globally authoritative. The durable Render authenticated-request cap also equals 200 but excludes anonymous readiness/edge rejections. Keep a separate total ledger and provider quota observation. |
| Public streams | At most 2 simultaneous; one during the idle-with-SSE window. Normal 95s, idle 22min, slow ≤45s. No automatic reconnect during sleep experiments. |
| Transfer | ≤32 MiB overall; target <12 MiB reserved/offered with one ≤8 MiB slow case plus bounded normal streams. Render byte reservations are conservative and can be consumed by unsuccessful admissions; inspect the actual remaining ledger. |
| Events | ≤1,000 reserved; planned 168 committed events plus one aborted allocation. Never repeat `events` or `atlas` to obtain a nicer result. |
| Database | Initial burst ≤4 concurrent event commands, paced at two events/second thereafter. Stop above 100 monitored commands per five seconds or a five-second command overrun. Shared event polling every 2s only while subscribed; due worker every 5s while available. Pool maximum 5 per server, minimum 0; monitoring connections are additional. |
| Time/cost | Non-renewing three-hour work deadline and ≤3 allocated service-hours, $0 additional cost. Record setup usage and remaining provider headroom before activation; the work deadline is not a provider billing cap. Owner must suspend the temporary service even when harness work has stopped. |

Codex can run local validation, approved runner/browser scenarios, bounded timing and sanitized evidence analysis. Owner dashboard actions cover credential/settings changes, deployment, provider logs/status and quota observation during quiet windows, and suspension/cleanup. No provider administration credentials are needed in the harness.

Estimate **65–90 minutes after activation**, including two separate 22-minute observation windows; approximately 20–30 minutes active measurement/operator work plus cold-start/cleanup allowance. This fits only if sufficient service-hour budget remains. Staying awake for one experiment does not establish an always-on scheduling guarantee.

## Evidence, cleanup and stop gate

Store sanitized timing/count/result JSON under the existing restricted private run directory's `evidence/`; capture run/boot/trace IDs, cursor sequences, scenario receipts, first-byte/frame/close timing, byte reservations, RSS/queue/pool metrics and supported storage measurements. Never export HARs, raw authorization headers, database URIs, secret-valued bindings or copied sessions. Record PASS/FAIL/UNVERIFIED independently for every criterion, including actual cancellation hops and sleep/restart evidence.

On uncertainty, transaction ambiguity, identity mismatch, quota/cost limit or provider throttling: stop new work, reconcile receipts through bounded authoritative reads and preserve evidence; no forced retries, counter resets or rollback.

After exporting evidence, match all cleanup targets against recorded temporary resource IDs and this run's owner marker. Close clients, stop work, owner suspend/delete only the temporary Render service, revoke the experiment user/keys, remove temporary Atlas allowlist entries, and remove the dedicated Atlas project/cluster and temporary Pages project. Branch deletion still requires explicit approval. Preserve local reports, private evidence and all original research/recovery artifacts. No production resources, databases or volumes are cleanup targets.

**Help & Guide impact:** none; no application feature or behavior changes. This operational readiness note is the documentation update. Credential rotation is waived by the owner; activation/execution approval is still required after completion of the missing private records and confirmation of actual service-hour headroom. No hosted requests, source changes, key generation, configuration changes or activation occurred during final preparation.
