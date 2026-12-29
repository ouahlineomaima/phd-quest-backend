# Phase 6.2.B.2 - isolated direct cancellation harness

## Current closure - supersedes setup instructions below

27 December 2026. **Run `957ebd06` CLOSED - READINESS GUARD FAILURE - NO CANCELLATION MEASUREMENTS.** Its single authorized controller invocation stopped at the first readiness response with `AUTHORITATIVE_BUDGET_OR_UNEXPECTED_REQUEST`. All six cancellation cases and hosted CORS/admission probes are NOT EXECUTED; feasibility remains UNVERIFIED. Local approval is false and the attempt journal is consumed. The owner confirmed service suspension; no boot-bound stop could be sent without a verified boot identity. Preserve resources/keys pending cleanup approval. See the [results report](PHASE-6.2-B.2-DIRECT-SSE-RESULTS.md).

The source/package fingerprints and published experimental branch remain preserved. This is a local post-execution documentation annotation; the published handoff is retained in the pinned commit. Setup/execution instructions below are historical reference, not authorization to resume, reset the journal, recreate keys or extend the fixed expiry. Stop for results review and cleanup approval.

## Historical preparation and publication handoff

27 December 2026. **ISOLATED PUBLICATION HANDOFF - STOP FOR OWNER INFRASTRUCTURE SETUP.** Implements only the accepted six-case plan, retained locally at `docs/feature-6/PHASE-6.2-B.1-DIRECT-SSE-PLAN.md`; that review document is outside this publication allowlist. The owner authorized publication of exactly the eleven prepared harness files and this document on the temporary backend branch below. Publication identity/verification is recorded separately in the restricted local manifest after the push; the commit cannot embed its own hash. No application code, dependency, hosting configuration or historical harness changes are included. The real-time foundation remains disabled. No hosted runtime request, resource creation, deployment, activation or application build is authorized by publication.

## Prepared identity and files

| Item                                  | Exact prepared value                                                                                |
| ------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Fresh run                             | `957ebd06-2e68-4fa1-83ee-0a3bfc1bc158`                                                              |
| Future Render Free service            | `phdq-f6-direct-api-957ebd06`                                                                       |
| Future API origin                     | `https://phdq-f6-direct-api-957ebd06.onrender.com`                                                  |
| Loopback browser fixture              | `http://localhost:19081`, bound only to `127.0.0.1`; occupied-port failure does not change the port |
| Approved temporary publication branch | `experiment/f6-direct-957ebd06`                                                                     |
| Public source directory               | `test/feasibility/direct-cancellation/` in the canonical backend                                    |
| Public fingerprint manifest           | Same directory, `source.public.json`                                                                |
| Private directory                     | `D:\PhD\phd-quest\phd-quest-backend\.artifacts\feature-6-direct\957ebd06\`                          |

The private directory contains `config.private.json`, `render.private.env`, `manifest.private.json` and `SETUP.private.md`. Two independent new 32-byte synthetic client/control keys are stored only in the restricted configuration/export; they were not used for local tests. ACLs permit only the current Windows owner and SYSTEM. No Pages export, third edge/proxy key, Atlas or production setting exists. Both execution gates are **false**; expiry, deployment/resource IDs and quota confirmations remain pending. The exact publication commit is pinned in the private config/manifest only after remote verification. There is **no consumed attempt or hosted ledger for this run**.

Ten public source payloads plus their public manifest form the eleven-file publication package: fresh profile/settings, standalone server, byte-identical copy of the old timing classifier, public fingerprint verifier, loopback fixture, inert HTML/client, bounded controller and focused tests. Everything is outside application bundles. The server uses Node built-ins only. Existing installed browser tooling is loaded lazily by the local controller, never by Render. No browser download or new dependency is required.

Bundle SHA-256: `61c588040d5ed8b38aee915f56298fd867e500363473f8284c5c191ba723cc51`. The canonical bundle digest hashes the ordered payload filename/digest list; the public manifest excludes itself to avoid self-reference. Individual payload hashes are in `source.public.json`. Classifier SHA-256 remains `59b8ef3715722d858a50ad762054cba5ff3133fcc5338e30c7b991ef6375606f`. Startup and controller preflight verify the package against the retained manifest. Use the separately verified publication commit, never a moving main tip, for Render setup.

## Implementation and accounting

- **Six streams only:** quiet/15-second-heartbeat crossed with reader-only cancellation, fetch abort and genuine owned-tab closure. No Workers/native/relay arms, Node direct-control repetition, automatic reconnect or unload abort handler.
- Browser fetch uses exact Render target, `Authorization` header, `Last-Event-ID`, `credentials: omit`, CORS, no-store and redirect rejection. The fixture makes zero remote requests until controlled calls. No keys in HTML, scripts, URLs, console or browser storage; no HAR/tracing capture. Context response headers and Retry-After must be readable.
- Exact-origin OPTIONS responses list Authorization explicitly, max-age zero, no wildcard or cookie permission. Every server HTTP request is counted before authentication/routing, including browser OPTIONS, rejected requests and unknown/platform traffic. Malformed HTTP also halts work. Stream admission verifies a corresponding preflight case marker; it does not pretend that Node-generated preflight is browser evidence.
- The controller reserves OPTIONS + GET before each browser operation; wrong-origin GET is conservatively reserved but must not dispatch. It verifies the server's **exact expected request count**, not merely its own fetch count. Readiness must be the first request of the activated boot. Any unsolicited provider health probe, browser retry, unexpected denial or count mismatch stops execution. Use TCP health checks and never manually browse endpoints.
- Hard limits remain **60 total HTTP requests, six streams, one concurrent, 16 KiB per request/stream, 1 KiB/frame, 1 MiB body reservation and local evidence**. At 60 requests the reservation is 983,040 bytes. One request is reserved for boot-bound stop. Server output is bounded per request; no request after the ceiling can admit a stream. Unsolicited external traffic can still arrive and increase the observed counter: these guards halt work, not guarantee provider billing or public-edge request exclusion.
- Measurement watchdog is ten minutes and interrupts in-flight fetch/browser operations. Necessary shutdown may additionally wait for an already configured fixture expiry and one bounded stop; this is not continued measurement. Overall service expiry is fixed at at most one hour. Expiry is not suspension and does not stop instance-hour accounting.
- At most **two timing receipts per case**, scheduled at 1,500 and 5,100 ms after the controller's action bracket ends. A closed, non-forced, same-boot response/zero slot with receipt received by the bracket's start +5,000 ms proves PASS. An open slot in a receipt requested after bracket end +5,000 ms proves FAIL. Natural closure first observed too late stays UNVERIFIED. Virtual schedule checks cover these cases and boundary values without a five-second simulation.
- First FAIL/UNVERIFIED, identity/boot/count discrepancy, budget/deadline failure or ambiguous control outcome stops the matrix; remaining cells are NOT EXECUTED. Forced cleanup is never a PASS. A failed case may await only its preset 15/35-second safety expiry, then the controller sends the single stop. No third timing receipt or mutation retry. Stop returns bounded final case snapshots and counters; stop ambiguity requires immediate owner suspension, never resend.
- Structured Render logs contain only allowlisted synthetic run/boot/case/stage/timing. Authoritative receipts are primary evidence; no Wrangler capture prerequisite. In-memory slot release is measured here; durable ticket/lease behavior remains a later isolated application check.

## Focused local evidence

**PASS: eight syntax checks and eight focused tests (about 4.3 seconds total test duration).** Cases cover:

1. Default-off behavior, forbidden application/old-experiment environment, exact identity/key/expiry/quota validation and execution rejection before network/fixture/browser/attempt work.
2. Two-receipt conservative timing, five-second boundary, forced cleanup and ambiguous results.
3. Exact CORS and authoritative counts for OPTIONS, denials, unknown requests and client/control role separation.
4. Synthetic loopback response cancellation/slot release, duplicate case rejection and single-active admission.
5. Short synthetic fixed-expiry cleanup labeled forced, excluded from natural PASS.
6. Six-stream cap, 60-request reserved stop, byte reservation and stale-boot stop rejection.
7. Byte-identical classifier, isolated source and inert/no-storage browser controls.
8. Actual installed Chromium browser with **loopback-only** synthetic server: five requests, three browser-generated OPTIONS, two allowed preflights, wrong-origin rejection, missing-bearer rejection, exposed headers and **zero streams**.

During final safety review, the environment guard was tightened to reject all previous `F6_*` experiment namespaces, and the controller watchdog was made interruptible during in-flight work. Only the affected guard case was rerun after each change; both reruns passed, with changed syntax checks. Do not count these reruns as additional distinct coverage. No local Workers comparison, application regression, hosted browser case or application build was repeated.

**UNEXECUTED:** all six browser-to-Render cancellation cases, hosted CORS, actual service identity/quotas, publication/deployment and ticket authorization. No hosted PASS is claimed. Direct-client IP trust remains an unresolved production security gate from the architecture review.

## Exact owner setup - reference only, wait for approval

1. **Owner-approved isolated publication.** The allowlist is exactly the eleven files in `test/feasibility/direct-cancellation/` and this handoff on the named temporary backend branch. Preserve main/production, their indexes/uncommitted work and historical branches. Private files and application foundation changes must not be published. Obtain the exact remotely verified commit from the private config/manifest before Render setup. Publication does not authorize hosted execution.
2. **Infrastructure approval.** Use a new isolated non-production Hobby workspace/service, Free instance, name exactly as above, auto-deploy OFF, **default TCP health check**, no disk, cron, database, custom domain, paid option, shared application environment group or monitor. No Cloudflare resource is necessary. Confirm no automatic charges and current headroom of **>=1 instance-hour, >=10 MiB transfer and >=1 pipeline minute**; if a build needs more than available, stop. Cost target is $0, contingent on those checks.
3. **Render configuration.** Existing backend repository, repository root, exact approved temporary branch/commit. Build command: `node --check test/feasibility/direct-cancellation/server.cjs`. Start: `node test/feasibility/direct-cancellation/server.cjs`. Set `NODE_VERSION=24.22.3` exactly, not a range. Managed `PORT` is honored on `0.0.0.0`. No npm install/build or dependency bootstrap. Render must not use the canonical `render.yaml` application defaults.
4. **Private values and expiry.** Copy only `render.private.env` into this new service. It defines `F6_DIRECT_ENABLED=false`, run/API/fixture identity and the two synthetic keys. Immediately before initial deployment, set one fixed ISO UTC expiry with milliseconds, no later than one hour after that initial deployment; save the identical value in export, Render and `config.private.json.expiresAt`/manifest. Do not extend it or regenerate keys if setup consumes time. Never add `AUTH_*`, `PHDQ_*`, MongoDB or previous experiment variables. Never paste keys into chat, command arguments or logs.
5. Record **actual** workspace/service/deployment IDs, exact commit, quotas and owner confirmations in the private config/manifest. Keep `resourceConfirmed`, `quotasConfirmed`, `logsCollecting`, `noAutomaticCharges` false until their facts are verified. Keep server enable and `HOSTED_EXECUTION_APPROVED` false throughout setup. Readiness checks must not issue HTTP requests. The disabled server needs only a TCP health check.
6. **Execution approval separately.** Prepare sanitized temporary Render Logs before activation. Owner enables only this service with the same pinned commit/expiry; record its exact new deployment and confirm Node/source identity. Only then promote recorded readiness and local approval. Reverify package fingerprints, no existing `attempt.json`/`evidence.jsonl`, port 19081 availability, service-hours/transfer headroom and >=10 minutes until expiry. The controller rechecks identity and time after its one readiness request. A port conflict is a blocker, never permission to stop another process or choose an unapproved port.
7. The future approved one-shot command, from backend, is:

   ```powershell
   & .\.artifacts\tools\node24\node-v24.22.3-win-x64\node.exe test/feasibility/direct-cancellation/runner.cjs run 'D:\PhD\phd-quest\phd-quest-backend\.artifacts\feature-6-direct\957ebd06\config.private.json'
   ```

   **Do not run it now or to inspect setup.** It consumes a new journal before its first network request and never retries. The existing browser helper uses installed Edge/Chrome/Chromium only; missing tooling is a blocker, not download permission.

8. On completion/failure, the controller closes only owned browser/context/loopback fixture and records the single stop outcome. Immediately suspend exactly `phdq-f6-direct-api-957ebd06`, even if expiry already halted the harness. Preserve receipt ledger, consumed journal, source manifest and sanitized owner logs. Separate cleanup approval is required before deleting the service or retiring keys. Never touch production or old run resources/evidence.

## Cold-start implications for future application tickets

No ticket is implemented here. In the later application, acquire a ticket through authenticated same-origin REST **after the backend wakes**, so its proposed 60-second validity starts at server issuance, not when the user first encounters a cold service. Reuse the existing approximately 70-second REST/75-second frontend header deadlines and bounded shared recovery; do not extend ticket lifetime or session activity to hide wake delays.

If direct admission outlasts the ticket or a Render loading/error response lacks CORS, treat it as a scoped transport failure, not proof of logout. Reconcile through existing coalesced same-origin auth/recovery only when needed, discard the uncertain bearer, and acquire a fresh ticket after Retry-After/backoff. Never reuse a consumed/ambiguous ticket, blindly replay a business mutation or let multiple tabs issue parallel warm-up requests. Preserve cursor/replay and authoritative REST fallback. Do not add uptime traffic, pre-emptive refresh, SSE self-keep-alive or automatic focus pausing. Render Free availability and direct-IP verification remain pre-release limitations.

**Help & Guide impact:** none; isolated disabled experimental preparation/publication adds no application behavior. This handoff and the public/private publication records document the work. Application tickets, production IP trust, activation, hosted execution and later phases remain gated. Stop for owner infrastructure setup; no resource creation or deployment is performed by this publication step.
