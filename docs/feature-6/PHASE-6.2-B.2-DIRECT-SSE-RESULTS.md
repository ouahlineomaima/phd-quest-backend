# Phase 6.2.B.2 - one-shot hosted attempt stopped at readiness

27 December 2026. Run `957ebd06-2e68-4fa1-83ee-0a3bfc1bc158` is **CLOSED - READINESS GUARD FAILURE - NO CANCELLATION MEASUREMENTS**. Overall browser-direct SSE feasibility is **UNVERIFIED**, not a measured cancellation FAIL. The owner confirmed the temporary Render service Suspended. Stop for results review and cleanup approval; no retry or later phase is authorized.

## Execution and identity

- Mandatory offline guards passed at `20:53:03.938 UTC`, with 2,929 seconds remaining before unchanged expiry `2026-12-27T21:41:53.693Z`. Port 19081, installed Edge/browser tooling, owner/SYSTEM credential permissions, unused attempt state, exact configuration and owner-confirmed quotas passed. No tests/builds were repeated.
- Preserved disabled deployment `dep-dcongm59fdbs739akbmg` separately from owner-confirmed active deployment `dep-dconk7l6e07s73bcl0n0`, service `srv-dconglt9fdbs739akaq0`, name `phdq-f6-direct-api-957ebd06`. No resource was created or changed by the controller.
- Exact commit `4aa11bf5f4abfd06ecaa746bff05c72eb0e316d2`, all published source bytes and bundle `61c588040d5ed8b38aee915f56298fd867e500363473f8284c5c191ba723cc51` passed local verification. Remote activation/Live/log collection and quotas were owner-confirmed, not independently queried through provider APIs.
- The consumed journal records the **single invocation** beginning at `2026-12-27T20:53:45.592Z`. Local approval was enabled only after guards passed, then restored false in the wrapper's `finally`. There was no second invocation, extra probe, reconnect or expiry extension.
- One direct authenticated `GET /ready` returned an HTTP 200 JSON response and passed its run-ID check. The controller then rejected its aggregate statistics with `AUTHORITATIVE_BUDGET_OR_UNEXPECTED_REQUEST`. It stopped before assigning a trusted boot ID, checking runtime commit/Node/bundle/expiry, opening the loopback fixture or launching the browser.

## Exact guard boundary and evidence gap

`test/feasibility/direct-cancellation/runner.cjs`, `get()` calls `validateCounts(body, ledger, stop)` before returning the readiness body or recording `stage: ready`. For this first request, the predicate requires:

- A statistics object and server request count at most the one reserved controller request, also at most 60.
- Server body reservation at most 1 MiB; emitted body bytes no greater than its reservation.
- `unexpected === 0` and `halted === false`.

The observed error establishes that at least one of these requirements failed. **The rejected response's statistics were not retained**, so the exact counter/value cannot be recovered from the saved ledger. Do not assert that prior user requests, Render HTTP health checks, quota exhaustion or a particular platform header caused the failure. Those are hypotheses requiring separate evidence. No additional request was sent to resolve the ambiguity and no guard was weakened.

The owner supplied two sanitized startup records: disabled boot `a63a1e8d-d2e0-47ad-afb5-1b9cda2c0990` at `20:43:26.441955894Z`, and enabled boot `d21b0218-ad0b-4016-9588-425d0f2105b1` at `20:51:11.72640726Z`. Both show the expected run, bundle and Node `24.22.3`. These corroborate startup configuration but contain **no HTTP counters** and cannot bind the discarded readiness response to that boot. Runtime commit/source/boot verification through the controller therefore remains **UNVERIFIED**; owner-reported commit/deployment identity is preserved separately.

## Cancellation and CORS results

| Browser action      | Quiet        | 15-second heartbeat | Timing bounds |
| ------------------- | ------------ | ------------------- | ------------- |
| Reader cancellation | NOT EXECUTED | NOT EXECUTED        | None          |
| Fetch abort         | NOT EXECUTED | NOT EXECUTED        | None          |
| Tab closure         | NOT EXECUTED | NOT EXECUTED        | None          |

Hosted CORS/exposed headers, wrong-origin and missing-bearer admission probes: **NOT EXECUTED**. No slot-release or natural/forced cancellation measurement occurred. Prior eight local harness checks remain accepted local evidence only; they do not supply a hosted PASS. The five-second criterion and original matrix are unchanged.

## Budgets and shutdown

| Item                                         | Recorded result                                 |
| -------------------------------------------- | ----------------------------------------------- |
| Controller-initiated HTTP requests           | One, against the temporary Render `/ready` only |
| Controller stream admissions                 | Zero of six; no browser or fixture started      |
| Controller body reservation                  | 16,384 bytes of 1 MiB                           |
| Accepted readiness body size                 | Bounded by 4,096 bytes; exact size not retained |
| Sanitized controller ledger                  | 611 bytes of 1 MiB                              |
| Authoritative server request/transfer totals | Unavailable; rejected counters were not saved   |
| Measurement watchdog                         | Not reached; early readiness failure            |
| Boot-bound stop                              | NOT ATTEMPTED - no verified boot identity       |

Do not certify the server-wide 60-request budget or provider billing from the controller's single reservation: unknown existing traffic/counters are exactly why readiness stopped. No database, Cloudflare or production request occurred.

The controller exited and cleared its watchdog. Browser/context/loopback fixture cleanup required no action because none had been created. The stop command was correctly withheld rather than sent with an unverified or owner-log-derived boot ID. The owner was immediately instructed to suspend the exact service and confirmed **Suspended**, supplying the startup logs above. This is owner confirmation, not a follow-up provider/runtime request. Remote enable configuration is preserved; suspension is not a claim that the remote environment variable was changed back to false.

Local `HOSTED_EXECUTION_APPROVED=false`. Source/default activation remains disabled, application code is unchanged, and the initial disabled Render export is preserved as setup evidence. Resources and the two experiment keys are **not deleted or retired**. They await separate cleanup approval; never reuse the consumed attempt or extend this expiry.

## Preserved evidence and next decision

Restricted directory: `.artifacts/feature-6-direct/957ebd06/`. Preserve `attempt.json`, `evidence.jsonl`, `execution-approval.private.json`, `execution-summary.private.json`, `render-owner-startup.private.json`, configuration/manifest, offline/publication receipts and source fingerprints. Ledger SHA-256: `b591659b746521517435cc278b8123adfe9060e4866a40b5297f641051b8efa6`.

Public payload fingerprints and the experimental Git branch remain unchanged. This results document and local closure annotations are uncommitted documentation; the original published handoff remains recoverable from the pinned commit. No tests, builds, harness correction, application/ticket implementation, new resource, commit or push followed the failure.

**Remaining blocker:** insufficient retained counter evidence to explain readiness rejection; actual browser-direct cancellation remains untested. Review this outcome before authorizing any narrowly scoped diagnostics or cleanup. This closed run must not automatically continue, and no direct-SSE architecture acceptance is implied. The real-time foundation stays disabled and Phase 6.2.B remains blocked.

**Help & Guide impact:** none; no application behavior changed. This report, handoff/status closure notes and private evidence/manifest document the outcome. Stop for results review and cleanup approval.
