# Phase 6.2.B - hosted cancellation results

26 December 2026. Run `3fe78c78` is **CLOSED — MEASURED FAILURE — CLEANUP COMPLETE**. The one approved controller invocation completed: **two direct controls PASS; all twelve Pages cases FAIL** the unchanged five-second upstream-cleanup criterion. Worker-hop attribution remains **UNVERIFIED**. Following suspension, the owner confirmed deletion of the temporary Render service and Pages project and unchanged production resources. Phase 6.2.B remains unaccepted; no later phase starts.

## Identity, approval and execution

Successful preflight and packaging evidence was reused. Corrected sanitized capture was started for exact Pages deployment `49ae3051-dc49-4aea-965f-719068973198`, compatibility date `2026-07-30`, flag `enable_request_signal`. No deployment, source/package change or repeated test/build was performed for this execution.

The owner confirmed the pinned Render commit and waived the unavailable dashboard deployment ID if unnecessary. That ID is **not independently verified**. The controller instead enforced runtime run identity, exact commit `6ed580894f6ea59f5d33fb0f7f0d5eb1a9aacd52`, server source hash, activation, unchanged expiry and a boot identity retained through shutdown. Measured boot: `b7fa05df-f8d5-4fc2-be30-5953954a45c3`. Server SHA-256: `1137a064bc0e7204a87265ec5479a249fdf18d661f689c3afaef14bc7791757f`.

The final local time gate recorded **640 seconds remaining**, above the required ten minutes, before the single invocation. Fixed expiry remained `2026-12-26T20:21:18.383Z`. The sequence was readiness, two direct controls, then twelve browser cases; each case was safely closed before the next. No mutation retries, reconnects, warm-up polls or second invocation occurred. The attempt journal is consumed and must not be reused.

## Direct Render controls

| Action              | Result | Conservative client-action-to-confirmation upper bound | Upstream open-to-close duration |
| ------------------- | ------ | ------------------------------------------------------ | ------------------------------- |
| Reader cancellation | PASS   | 3,012 ms                                               | 291 ms                          |
| Fetch abort         | PASS   | 2,976 ms                                               | 114 ms                          |

Both controls closed naturally as `client-disconnect`, without safety expiry. The upper bounds establish the five-second PASS. Open-to-close duration is a different measurement and must not be presented as cancellation latency.

## Pages cancellation matrix

Each value is a **FAIL lower bound after the client action**: an authoritative upstream snapshot still showed the stream open beyond five seconds. It is not the eventual cleanup time.

| Arm / action                          | Quiet           | Existing 15-second heartbeat |
| ------------------------------------- | --------------- | ---------------------------- |
| Native / reader cancellation          | FAIL > 5,108 ms | FAIL > 5,111 ms              |
| Unchanged relay / reader cancellation | FAIL > 5,114 ms | FAIL > 5,113 ms              |
| Native / fetch abort                  | FAIL > 5,111 ms | FAIL > 5,106 ms              |
| Unchanged relay / fetch abort         | FAIL > 5,109 ms | FAIL > 5,104 ms              |
| Native / tab closure                  | FAIL > 5,104 ms | FAIL > 5,112 ms              |
| Unchanged relay / tab closure         | FAIL > 5,108 ms | FAIL > 5,103 ms              |

- **Quiet: six forced closures.** Fixture safety expiry caused cleanup approximately 15,001-15,008 ms after upstream open. Forced cleanup is not successful cancellation propagation.
- **Heartbeat: six late natural closures.** After the browser received the first heartbeat and cancelled, upstream closure was recorded approximately 30,034-30,046 ms after upstream open, near the next heartbeat. No safety expiry caused those closures. This is consistent with write-associated disconnect detection, but does not establish the responsible layer or exact client-to-close latency.
- Cross-host clocks were not assumed synchronized. PASS/FAIL uses conservative causal bounds and authoritative snapshots, not subtraction of browser, Workers and Render wall clocks.

## Per-hop evidence and limitations

The owner supplied synthetic Render console logs after confirming suspension. All **14 case IDs** correlate with saved controller records, measured boot and server source hash. They show upstream `request.aborted`, `response.closed` and `socket.closed`; the six quiet cases also show `forced.safety-expiry`. Receipt/log differences of at most two milliseconds do not change classification. Normalized evidence is retained privately without request headers or credentials.

The corrected deployment-specific Pages tail had an observed CLI connection but retained **zero sanitized Worker records**. Incoming Workers abort, downstream cancellation callback and outbound signal propagation are therefore **UNVERIFIED**. Local framing tests establish parser behavior only, not hosted event delivery. Missing records do not prove a callback did not execute. End-to-end FAIL results are independently supported by client actions and authoritative upstream snapshots.

Earlier owner logs showing `NODE_VERSION_MISMATCH` under Node 24.24.0 belong to a failed startup before the corrected deployment, not the measured boot. The measured server passed its pinned runtime guard.

## Consumption and shutdown

| Meter                                      | Recorded use               | Approved limit      |
| ------------------------------------------ | -------------------------- | ------------------- |
| Controller Render requests, including stop | 67                         | 120                 |
| Controller Function requests               | 13                         | 60                  |
| Stream admissions                          | 14; at most one concurrent | 14 / one concurrent |
| Conservative reserved body transfer        | 892,928 bytes (872 KiB)    | 2 MiB               |
| Controller evidence ledger                 | 41,657 bytes               | 768 KiB             |
| Retained sanitized edge evidence           | 0 bytes / 0 records        | 128 KiB             |

The last timing snapshot, before final cleanup/stop, reported 65 server requests, 14 streams and 47,774 conservatively counted payload bytes. It is not a post-shutdown counter or provider billing measurement. Control-plane, tail and static-asset traffic is distinct from controller counters. Owner-recorded preflight headroom was 749 service-hours, 5,000 MiB transfer and 1,000 Function requests; no provider billing verification or exact service-hour consumption is claimed. No paid resource/upgrade was used.

The single boot-bound global stop was confirmed. The controller completed owned browser/context cleanup; the owned tail was interrupted and remaining owned capture processes verified zero. Private execution approval is **false**. The owner confirmed only `phdq-f6-62b-cancel-api-3fe78c78` Suspended; this is owner confirmation, not a Render API verification. Remote enable configuration was preserved rather than changed during shutdown.

No database, production endpoint, account, research record or existing application process was touched. At measurement shutdown, resources and keys remained intact. The subsequent approved cleanup records owner-confirmed deletion of only the temporary Render service and Pages project, and logical retirement of only their three experiment keys. Fixed expiry, package/source fingerprints, consumed journal and measurement evidence remain preserved. No commit, push, redeployment, expiry extension or retry occurred.

Private evidence directory: `.artifacts/feature-6-cancellation/3fe78c78/`. Preserve `attempt.json`, `evidence.jsonl`, `continuation-approval.private.json`, `execution-summary.private.json`, `render-owner-evidence.private.json`, manifest and historical records. Ledger SHA-256: `3b9bd5aca182f22873e3743153c89339edf40f6c0c2df40304b8e3927105fdd5`.

Cleanup details are in the [completion record](PHASE-6.2-B-CLEANUP-READINESS.md). Key values were replaced only in `config.private.json`, `pages.private.env` and `render.private.env`; the manifest records final cleanup. A separate restricted `credential-retirement.private.json` preserves original/post-redaction hashes and scope. Original measurement hashes and historical receipts were not rewritten. Credential retirement is logical, not guaranteed physical erasure. The experimental Git branch and all application changes remain preserved; no hosted request or additional test accompanied cleanup.

## Historical prerequisite and correction

The first authorized preparation stopped **before measurements** when cached Wrangler 4.177.0 emitted `JSON.stringify(data, null, 4)` while `runner.cjs sanitize-tail` parsed individual lines. Missing records were not treated as missing cancellation. Source references: cached `wrangler-dist/cli.js`, `jsonPrintLogs` around line 181903 and `Logger.json` around 25961; runner `sanitize-tail` branch. The owner suspended the service; the historical stop record remains intact.

The separately approved local correction added `tail-framer.cjs` and focused tests without changing deployed code. Pipeline: **Wrangler -> bounded local framer -> unchanged sanitize-tail -> sanitized evidence**. It accepts fragmented UTF-8/multiline envelopes and nested console payloads, reuses the allowlist, excludes request/header/exception data, and never persists raw envelopes. Bounds: 64 KiB frame, depth 32, 256 payload visits, payload depth eight, 128 KiB output, 4 KiB preamble lines/decoding slices and 64 KiB cumulative preamble. Capture disables Wrangler disk logs and restores prior encoding/environment settings.

Accepted local correction evidence: **six focused tests PASS** for framing, redaction, malformed input and memory/output limits; two affected cases passed again after lint-only escape cleanup. Syntax, targeted lint and PowerShell AST parsing passed. No application suite/build was repeated. These parser results are separate from the absent retained Worker records. Published source/deployed package fingerprints remain unchanged.

## Decision required

Both native and unchanged relay paths failed; relay logic alone does not explain the result. The boundary is within the tested browser -> Pages -> Render path. However, direct controls used a Node client and no Worker records were retained, so exclusive Cloudflare attribution would overstate the evidence.

Keep the real-time foundation disabled and Phase 6.2.B blocked. Review this evidence before authorizing a narrowly scoped attribution investigation, upstream issue or alternative transport/hosting decision. No speculative fix, shortened heartbeat, relaxed threshold, cancellation endpoint, runtime upgrade or new run is authorized. This run is closed and must not resume, regardless of remaining expiry time.

**Help & Guide impact:** none; isolated experimental tooling activates no user-facing feature. Updated this report, hosted handoff and Phase 6.2.B status. Application implementation and unrelated uncommitted work remain preserved.
