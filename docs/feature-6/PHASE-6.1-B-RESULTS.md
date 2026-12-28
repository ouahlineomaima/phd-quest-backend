# Phase 6.1.B — hosted feasibility results

25 December 2026. Run `dfc3be2a`; experimental commit `8f5004f320fbf1693b7ce9e8e1545d5e3cdb4f5a`. The owner approved execution and accepted the isolated credential-exposure/rotation waiver. Measurements completed; **experimental work is durably halted, all streams are closed and the local runner approval gate is false**. Owner suspension of the temporary Render service has been requested but is not yet confirmed. No Phase 6.2 implementation is authorized by these results.

## Results

| Criterion | Result | Actual evidence |
| --- | --- | --- |
| Run/configuration and activation gates | PASS | Saved resource identifiers and temporary origins matched the local profile; 2.05 conservative allocation hours and ample owner-confirmed Free instance hours remained at approval. Render logs supplied by the owner confirm the pinned commit and Node 24.22.3. No production target was used. |
| Pages → Render streaming past 75 seconds | PASS | Both full normal streams closed at 95,001 ms on Render. Observed first frame 378 ms, frames after 75/90 seconds, largest observed active-workload frame gap 9,590 ms. The later idle response also preserved `text/event-stream` and `no-store, private`. |
| Cursor forwarding, replay and audience isolation | PASS | Requested `a:1`, received `a:2` next; no duplicate IDs and no cross-audience event IDs. Audience B using an A cursor received 403. This is synthetic-key isolation, not hosted application-session integration. |
| Bounded reconnect/cooldown | PASS | One armed 429, two total attempts, next request after 5,164 ms; no mutation replay. |
| Reader-cancel cleanup ≤5 seconds | FAIL | Exact trace correlation puts backend close about 15.4 seconds after the local cancel action. Client/server clocks are not formally synchronized; the approximate delay is still clearly beyond target. The earlier informal tab-close label was corrected: this slow trace belongs to reader.cancel. |
| Tab closure and fetch abort | PASS for observed cleanup | Tab-close backend cleanup was about 1.2 seconds by trace correlation. Fetch abort also released its subscriber; a precise independent per-hop timing bound was not captured for that path. |
| Cancellation at every Cloudflare hop | UNVERIFIED | Client and Render traces were captured, but Cloudflare edge cancellation telemetry was not collected independently. Downstream closure alone is not proof of each hop. |
| Controlled slow reader — backend bounds | PASS | Existing runner paused consumption for 10 seconds; 8,388,211 bytes in 26,282 ms, within 8 MiB/45s. Client buffered 16,485 bytes while paused. Backend writer maximum 16,391 bytes, below 64 KiB plus one frame; slow-stream RSS delta 393,216 bytes, below 16 MiB. |
| Slow reader — end-to-end edge memory/backpressure/CPU | UNVERIFIED | Small backend queues do not establish bounded Cloudflare memory or exclude buffering there. No load escalation/OOM experiment was attempted. |
| Transactions, ordering, abort and missed signals | PASS | Eight seed events and 160 sample commits; one intentional abort left no event/entity. Final audience counts 44/44/40/40, contiguous throughout. All 168 events survived two observed process restarts. Deliberately missed post-commit signals were recovered by bounded reads. |
| Scoped workload latency and pool | PASS | 169 timed attempts including the intentional abort: median 42 ms, p95 48 ms, maximum 192 ms; zero transaction callback retries. Peak checked-out connections 3, no checkout failures. Pool configuration remains maximum 5 per server/minimum 0. |
| Shared polling/fan-out | PASS | 24 logical recipients, 8 shared sample finds and 1,056 logical deliveries, rather than one database find per recipient. These are in-memory recipients, not 24 physical SSE clients. |
| Database operation measurement | PASS, bounded sample | Over the 511.011s recorded active-measurement interval, 1,248 monitored commands, average 2.44/s, including 351 event-read calls. Command guard never stopped the run. Driver command counts are not Atlas billing-operation counts; exact peak server operations and cumulative whole-run totals were not captured across restarts. |
| Total Atlas connections including SDAM | UNVERIFIED | CMAP/pool observations exclude additional monitoring sockets. Eleven connection creations in the active sample are cumulative churn, not simultaneous occupancy. |
| Atlas storage statistics | PASS | Supported dbStats/collStats succeeded under existing scope. The 168 small events occupy 24,074 logical bytes, average approximately 143 BSON bytes/event; event index allocation 77,824 bytes. Empty event-index baseline was 8,192 bytes. Small-sample allocated index pages are not a linear production storage forecast. |
| No-SSE 22-minute observation and restart recovery | PASS for procedure/recovery | Zero experiment requests during 20:53:55–21:15:55 UTC. The subsequent readiness request returned 200 in 12,941 ms with a different boot ID. Owner logs show the new process starting at 21:16:16 UTC. |
| Durable overdue work and obsolete suppression | PASS | One live receipt, obsolete job suppressed. Live completion was approximately 5.3s after client-observed readiness; timestamps span client/server clocks. Subsequent snapshots after another restart still show exactly one receipt. Original limits/deadline survived both restarts. |
| Idle with SSE | PASS for observation; availability limitation found | Exactly one request during the full 21:17:05–21:39:05 UTC window. Stream ended normally after 899.346s client-side/899.353s server-side despite 15s heartbeats; no reconnect occurred. Owner logs confirm closure at 21:32:05 UTC and another process start on wake at 21:39:39 UTC. Next readiness took 12,773 ms with another boot ID. Uninterrupted 22-minute SSE availability was not achieved. |
| Exact provider sleep timing/cause | UNVERIFIED | Owner dashboard spin-down/restart was not observed during the no-SSE window; startup/closure logs and changed boot IDs confirm process changes. No explicit provider spin-down reason was supplied. Do not equate a missing dashboard message with an awake service or claim the exact cause is proved. |

## Budgets and shutdown

- 27 operator-issued API requests / 200: 24 authenticated admissions plus 3 anonymous readiness calls. Source-local ledgers and durable counters reconcile. Static assets were outside the packaged Function route. No experiment requests were made in the no-SSE window; the SSE window had only its original subscription.
- Peak two public streams; all closed. Conservative transfer reservations 8.5 MiB / 32 MiB. 169 event allocations / 1,000, comprising 168 commits and one aborted allocation. No budget reset, scenario replay or privilege expansion.
- Approximately 56 minutes from local execution approval to shutdown, with roughly 1.1 conservative allocated service-hours still remaining at finalization. Free-resource/quota evidence is owner-confirmed; no paid resource or upgrade was requested. Provider invoice/CPU telemetry was not accessed.
- Stop returned HTTP 200 at 21:40:27 UTC. The final metrics confirm `halted=true`, reason `OWNER_STOP`, zero open streams, 168 stored events and one receipt. Local `HOSTED_EXECUTION_APPROVED` is now false. Existing keys, URI and other configuration values were preserved.
- **Owner must suspend only `phdq-f6-61b-api-dfc3be2a`.** Production `phd-quest-api` must remain running. A successful harness stop is not proof of infrastructure suspension. Retain Atlas, Pages and private evidence for review; later cleanup follows exact recorded temporary IDs and never targets original databases/volumes or recovery artifacts.

One initial browser orchestration wait used too short a timeout and ended before completing the long read observation. The eight-event command was reconciled as complete and never replayed; only the unfinished read-only observation was repeated. The one-time Atlas, cooldown, schedule-idle and stop commands each ran once. No ambiguous mutation outcome remained.

## Decisions supported by the evidence

The controlled-fetch/proxy candidate transports SSE beyond the existing 70/75-second limits, and the Atlas Free transactional event/catch-up approach worked within the bounded sample. Preserve transactional durable events, shared indexed polling, explicit cursor recovery, scoped backoff and the existing single-client pool model.

Before adopting the candidate in application code, address the reader-cancel teardown path and obtain missing edge cancellation/backpressure evidence. Prefer explicit AbortController-based teardown with cursor recovery; do not hide the delay by increasing limits or treating HTTP EOF as complete application success. This is a recommendation, not an implemented correction.

Do not use an open SSE connection or heartbeats as an always-on Render Free guarantee: this subscription ended after about 15 minutes and the next request encountered a fresh process. Durable catch-up after wake worked, but punctual background reminder delivery while asleep remains unsupported by this evidence. The later hosting/scheduling decision remains necessary before release. Cloudflare Cron, Web Push delivery and real application-session SSE integration were not added or tested here; accepted Phase A evidence was reused where applicable.

## Evidence and preservation

Sanitized timing/count/receipt evidence and the final execution summary remain under the existing restricted ignored run directory `.artifacts/feature-6-hosted/dfc3be2a/evidence/`. No HAR, raw authorization header, secret-valued binding or copied user session was collected. Actual provider resource IDs and credentials remain private. Source branch references and experimental publication are unchanged; only ignored orchestration/evidence files, the private execution gate/manifest and operational documentation were updated.

No production access, new dependency, application source change, migration, extra infrastructure, build, packaging/local feasibility regression campaign, commit, push or Phase 6.2 implementation occurred.

**Help & Guide impact:** none; this is standalone operational feasibility work. This report and readiness follow-up are the documentation updates. Phase 6.1.B results await owner review, with the failed and unverified criteria retained rather than marked accepted.
