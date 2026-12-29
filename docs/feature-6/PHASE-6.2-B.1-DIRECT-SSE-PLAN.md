# Phase 6.2.B.1 - browser-direct cancellation feasibility plan

27 December 2026. **Plan only; no harness implementation, resource creation, publication, deployment or measurements authorized by this document.** Companion [architecture review](PHASE-6.2-B.1-DIRECT-SSE-REVIEW.md). Keep the application real-time foundation disabled.

## Smallest experimental architecture

Use **one fresh temporary Render Free web service** for a dependency-free synthetic HTTP/SSE server and secured control/receipt routes. Serve the inert browser fixture from a new loopback-only static server on a free non-application port, proposed `http://localhost:19081` after checking availability. Browser fetch goes directly to the new Render HTTPS hostname: no Pages, Worker, application proxy or database. Different hosts and schemes exercise actual cross-origin fetch, browser-generated Authorization preflight and `Sec-Fetch-Site: cross-site` without a second hosted resource.

This tests the actual browser-to-Render network path from the owner's machine. It does **not** certify production Pages-origin configuration, browser diversity, future ticket authorization or long-duration reliability. Exact production HTTPS origin/CSP/CORS settings require later targeted application acceptance. If an HTTPS-hosted fixture is subsequently necessary, request separate approval for a fresh Render static site or Pages project; do not silently add one or reuse production/deleted resources.

Reuse only code patterns from `test/feasibility/hosted-cancellation/`: dependency-free server lifecycle, initial SSE frame, 15-second heartbeat, bounded control receipts, controller reservation journal, `timing.cjs`, browser reader/abort controls and sanitized logging. Existing client URLs, profile/origin guards and direct controls are incompatible unchanged: prepare new isolated adapter files under a distinct directory after approval, leaving old harness/source fingerprints intact. No new runtime/dependency or repeated Cloudflare/Linux comparison.

Generate a **new run UUID/resource name**, a new unused attempt directory and two independent 32-byte synthetic client/control keys only after preparation is authorized. Never reuse `3fe78c78`, its keys, expiry, deleted resources or consumed journal. Pin Node 24.22.3, source fingerprints and exact host/service identity. The synthetic client bearer is not an implementation of connection tickets: ticket security is tested later.

Bind client bearer only to `/stream` and exact fixture Origin; restrict control key to readiness, bounded case receipts and one boot-bound stop. Keys stay in restricted local/environment configuration; client key is supplied to browser memory through the existing owned browser controller, not assets, URLs or console output. Do not capture raw request headers, HAR files, browser profiles, network traces containing credentials or unfiltered provider logs. No MongoDB, production environment groups, real sessions, Google or email configuration.

## Infrastructure setup for later owner approval

1. Use an isolated non-production Hobby workspace, a fresh Free service and existing repository. Any temporary branch publication requires its own approval. No auto-deploy, persistent disk, paid option, custom domain, uptime monitor or external database. Standalone Node start/build syntax-check commands only; no application npm installation/build is needed.
2. Record exact service ID, hostname, source commit/hash, Node version, owner and quota headroom in a restricted private manifest. Confirm free plan, no automatic charge exposure, at least one remaining instance-hour, 10 MiB transfer headroom and sufficient pipeline allowance. Existing experiment quota records are historical and cannot establish current headroom.
3. Use independent default-false server enable and local execution approval gates. Fix an expiry no later than one hour from initial deployment; require at least ten minutes remaining before controller start. Never renew that run, reset counters/journal or retry an uncertain request.
4. Owner prepares temporary Render logs before readiness; sanitized controller receipts are primary evidence, so no Wrangler log pipeline is required. Confirm exact source/runtime/boot identity before streams. No production endpoint is used, even for controls.

Expected additional hosting cost **$0**, conditional on confirmed remaining free allowances. Render counts Free service hours at workspace level and bandwidth/build usage can trigger charges or suspension; [official free-tier documentation](https://render.com/docs/free) governs the check. Expiry stops experimental work, not service-hour accounting: prompt owner suspension/deletion is mandatory. No quota is verified by this planning step.

## Minimal matrix and browser rules

One current installed Chromium-based browser, fresh owned context, no copied profile/session. Six admitted streams total, sequentially; no separate Node-control rerun and no native/relay arms. Existing Node-direct results are reference evidence only.

| Client cancellation action           | Quiet stream                 | Existing heartbeat every 15 seconds |
| ------------------------------------ | ---------------------------- | ----------------------------------- |
| `reader.cancel()` only               | One case after initial frame | One case after first heartbeat      |
| Fetch `AbortController.abort()` only | One case after initial frame | One case after first heartbeat      |
| Close the owned browser tab          | One case after initial frame | One case after first heartbeat      |

Reader-only cancellation must not also abort the fetch until after classification/cleanup. Tab closure must not install an unload/pagehide handler that explicitly aborts: measure genuine browser teardown. The controller/receipt channel remains outside the closed tab. No automatic reconnect, cancellation endpoint or extra heartbeat. Quiet fixture safety expiry remains 15 seconds; heartbeat fixture expiry remains 35 seconds. Neither forced deadline can count as a cancellation PASS.

Before the matrix, perform one bounded browser preflight check using the same header set as future direct transport (`Authorization`, `Last-Event-ID` when supplied, `Accept`). Require exact Origin, GET/OPTIONS, explicit Authorization permission, observable context/Retry-After headers, no cookie permission, redirects or caching. Configure experiment preflight max-age zero so each case's actual OPTIONS can be observed. Client fetch uses `credentials: omit`, `mode: cors`, `cache: no-store`, `redirect: error`. Add only two non-stream denial probes: wrong Origin (same local fixture via 127.0.0.1) and missing/invalid bearer. Verify neither allocates a slot. Browser-blocked reads alone do not prove server-side denial; use sanitized authoritative counters.

## Measurements and classification

Each fresh case UUID appears only as non-secret correlation metadata. Capture controller monotonic action bracket `[a,b]`, browser action/frame events and server run/boot/case records: open, request aborted, response close, socket close when observable, close reason, forced flag and active-slot count. Use bounded authenticated receipt snapshots and owner-collected sanitized Render lines; no cross-host clock subtraction. Control requests never force closure before classification and must not share the stream's client AbortController.

The slot here is the synthetic server's authoritative in-memory admission slot, not a MongoDB lease. This no-Atlas experiment cannot certify durable production lease release; reuse accepted Phase 6.2.A lease evidence and verify ticket-integrated leases later with isolated synthetic databases.

- **PASS:** confirmed same-boot natural client-disconnect/response closure and slot count zero, with a causally subsequent receipt received no later than `a + 5,000 ms`. The existing classifier supplies the conservative upper bound. Log socket closure as corroboration, distinguishing a stream response ending from a provider's pooled keep-alive TCP connection; never claim browser-to-edge TCP closure from Node-side logs alone.
- **FAIL:** an authoritative same-boot snapshot requested at/after `b + 5,000 ms` still shows the stream open or its slot occupied. Forced safety/owner cleanup cannot repair that result.
- **UNVERIFIED:** missing action timing, identity/boot change, CORS admission failure, insufficient causal bound, inaccessible receipt/log evidence, or forced closure before natural timing can be established. A successful fetch/read cancellation promise is not backend-cleanup proof.
- **Overall gate:** all six natural cancellation cases and CORS/admission checks must PASS. Passing six cases is feasibility for the selected browser/path, not application security or all-browser acceptance. Record actual timings and missing evidence without weakening the five-second target.

## Hard budgets and stopping rules

| Budget                                | Ceiling                                                                                                                   |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Admitted streams / concurrent streams | Six / one                                                                                                                 |
| All Render HTTP requests              | 60, including OPTIONS, denials, readiness, receipts and reserved stop                                                     |
| Outbound/body reservation             | 1 MiB; reserve at most 16 KiB for each of the 60 requests (960 KiB total), covering stream bodies within that reservation |
| Per-stream/frame bytes                | 16 KiB / 1 KiB                                                                                                            |
| Local sanitized evidence              | 1 MiB total; no raw credential envelopes                                                                                  |
| Controller measurements               | Ten minutes maximum; expected 3-5 minutes                                                                                 |
| Entire temporary enabled window       | Fixed expiry, at most one hour; setup/suspension time counts toward free hours                                            |

Count actual browser preflights and server requests as well as controller requests. Bound every control response and rejected request's body. Reserve enough request capacity for final receipts and one stop before any next dispatch. At most two receipt reads per case: one targeted to establish a <=5-second upper bound and one at/after the deadline if necessary. Browser preflight caching never justifies increasing the request budget. Provider metadata/TLS/header overhead is additional to body accounting; keep 10 MiB quota headroom and stop if transfer/resource uncertainty defeats the cost bound.

Stop immediately on any cancellation FAIL/UNVERIFIED, CORS/security failure, resource/source/boot mismatch, deadline/budget exhaustion or ambiguous control outcome. Mark later cases NOT EXECUTED. Preserve partial results. If a five-second failure needs safety-expiry cleanup, allow only that already configured bounded cleanup, then issue the single reserved boot-bound stop; no new stream or retry. Never trigger owner-stop before a purported PASS measurement. If cleanup/stop is ambiguous, do not resend it: request owner suspension immediately.

## Cleanup and revised implementation gate

In `finally`, close only owned browser/context/local fixture, send at most one reserved boot-bound stop and preserve the consumed journal, source fingerprints, bounded receipts, sanitized logs and quota counters. Immediately ask the owner to suspend the exact temporary service; later owner-approved deletion/retirement must preserve redacted local evidence and explicitly distinguish logical key retirement from physical erasure. No shared service, database, production resource, old experimental branch or historical evidence is touched.

If all cases PASS, present evidence for approval before implementing the ticket/transport architecture. If any case fails, direct SSE remains unaccepted; report the demonstrated browser-to-Render boundary and stop for architectural alternatives. Do not resume the Pages investigation or silently shorten heartbeat/relax cleanup. If evidence is insufficient, request only a separately justified follow-up; never automatically repeat the run.

**Help & Guide impact:** none at this stage. This plan and the companion review are the only deliverables. Later enabled transport needs user-facing recovery/availability guidance and Privacy assessment in its own implementation cycle. Stop for owner review and approval.
