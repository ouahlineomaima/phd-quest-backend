# Phase 6.2.B.2 - d4df6c21 consolidated hosted outcome

**Final cleanup update - 27 December 2026:** owner-confirmed deletion of service `srv-dcood9avcj2c7395lm80` / `phdq-f6-direct-api-d4df6c21`, with production unchanged. Status: **CLOSED - READINESS GUARD FAILURE - CLEANUP COMPLETE**. Its two keys were logically retired from `config.private.json` and `render.private.env` (four replacements), with zero residual matches across 217 scoped files. The private manifest and `credential-retirement.private.json` retain separate original/resulting hashes; seventeen other pre-existing run files, including the consumed journal and ledger, remain byte-identical. Branch/source/package fingerprints and repository indexes/refs/application diffs were preserved. No physical erasure is claimed. Local approval is false and no run-specific processes remain. The execution report below is historical evidence; its pending cleanup instructions are now fulfilled. Direct SSE remains **UNVERIFIED**, not a measured cancellation failure. Further SSE investigation is suspended indefinitely; see the [polling continuation proposal](POLLING-CONTINUATION-PLAN.md). No hosted access, application changes, builds, tests, commits or pushes occurred for closure.

27 December 2026. **CLOSED - READINESS GUARD FAILURE - NO CANCELLATION MEASUREMENTS.** The single authorized attempt stopped at its first readiness response. All six cancellation cases and hosted CORS/admission checks are NOT EXECUTED. Direct browser-to-Render SSE feasibility remains **UNVERIFIED**, not a measured cancellation FAIL. The owner confirmed the temporary service Suspended. No automatic retry, expiry extension or later-phase work is authorized.

## Confirmed cause and limits of attribution

The retained sanitized diagnostic reports:

| Field                                                   | Observed value |
| ------------------------------------------------------- | -------------- |
| Controller / expected server request count              | 1 / 1          |
| Actual server request count at readiness                | 3              |
| Bearer-denied / unexpected counters                     | 2 / 2          |
| Preflights / origin denials                             | 0 / 0          |
| Streams / active slots                                  | 0 / 0          |
| Enabled / halted                                        | true / false   |
| Server reserved body bytes                              | 49,152         |
| Server body bytes before the current readiness response | 48             |

Exactly three predicates failed: **`requests.withinReservation`**, **`requests.expected`**, **`unexpected.zero`**. Readiness was request three, not the sole reserved first request. The server was enabled and not halted; request and byte ceilings were not exhausted at this snapshot.

Under the pinned server's accounting paths, the two earlier server requests both reached bearer denial after an unrecognized-path classification. Each bearer failure terminates that request before later routing, so the counters establish two earlier unauthorized requests on unrecognized paths. Their exact URLs, methods and senders were not captured. Do not attribute them to Render health checks, owner navigation, crawlers or another sender without additional evidence. The 48 prior body bytes are consistent with the two bounded bearer-denial responses; the serialized byte statistic excludes the current response body by design.

The guard behaved as specified: no baseline subtraction, counter reset, unexpected-traffic exemption or relaxed criterion was applied. Corrected diagnostics persisted one **534-byte** allowlisted rejection record before stopping, within the 2 KiB diagnostic cap. This new evidence does not retroactively establish the cause of closed run `957ebd06`, whose rejected counters remain unavailable.

## Identity and execution

- Branch `experiment/f6-direct-d4df6c21`, commit `3ee808049acc773bcca20a3337bb6830ab79304e`; approved thirteen source files plus handoff were published and verified through the isolated-index procedure. Existing branches, both real indexes and application changes were preserved.
- Source bundle `cc6abfba8c5ee3ccc1a8f80a15ac87c044adcc5206339f578df492a2b84951f4` and committed payload bytes passed final offline guards. No tests or builds were repeated. Port 19081, existing browser tooling, protected credentials and unused attempt state passed.
- Offline guard timestamp `2026-12-27T21:47:11.200Z` had 3,351 seconds remaining before unchanged expiry `2026-12-27T22:43:02.392Z`. The exclusive journal records one invocation at `2026-12-27T21:47:43.088Z`; no second invocation occurred.
- Owner-confirmed workspace `tea-dco15nlckfvc73f9logg`, service `srv-dcood9avcj2c7395lm80`, disabled deployment `dep-dcood9ivcj2c7395ln8g` and active deployment `dep-dcooe07b9u1s73fiq0a0` were recorded separately. Free plan, TCP health check, auto-deploy off, no automatic charges, remaining quotas 749 hours / 5,000 MiB / 105 pipeline minutes and live activation/log collection were owner-confirmed, not independently queried through provider APIs.
- The readiness HTTP 200 JSON passed run-ID and boot-UUID syntax validation, then failed statistics validation. Runtime commit/Node/bundle/expiry checks and trusted boot assignment were **NOT REACHED**. No trusted boot was retained for a stop command.
- Owner-supplied startup logs show disabled boot `ebc525b6-0bb6-4977-b4df-af8630711e20` at `21:44:29.763521852Z`, and enabled boot `548a7a42-6707-4a93-be06-c8bff40afac9` at `21:46:17.080811249Z`, both with Node `24.22.3` and the expected bundle. These corroborate startup settings but do not bind the discarded readiness identity fields to that boot or identify the preceding requests.

## Matrix and budgets

| Action              | Quiet        | Existing 15-second heartbeat | Timing bounds |
| ------------------- | ------------ | ---------------------------- | ------------- |
| Reader cancellation | NOT EXECUTED | NOT EXECUTED                 | None          |
| Fetch abort         | NOT EXECUTED | NOT EXECUTED                 | None          |
| Genuine tab closure | NOT EXECUTED | NOT EXECUTED                 | None          |

Hosted preflight/exposed-header checks, missing-bearer and wrong-origin probes: **NOT EXECUTED**. Neither browser nor loopback fixture was started. The two earlier bearer denials are unsolicited traffic evidence, not results of the planned admission probes.

| Budget/evidence                                | Recorded result                                 |
| ---------------------------------------------- | ----------------------------------------------- |
| Controller HTTP requests / stream admissions   | 1 / 0                                           |
| Authoritative server snapshot / ceiling        | 3 requests / 60                                 |
| Controller body reservation / ceiling          | 16,384 bytes / 1 MiB                            |
| Server body reservation at rejection / ceiling | 49,152 bytes / 1 MiB                            |
| Readiness response body                        | Bounded to 4,096 bytes; exact size not retained |
| Sanitized ledger / ceiling                     | 1,145 bytes / 1 MiB                             |
| Rejection records                              | One, 534 bytes / 2 KiB                          |
| Measurement watchdog                           | Not reached; early readiness stop               |
| Final provider/server totals after response    | Not observed                                    |

Captured counters show no ceiling exhaustion. They do not certify all later external traffic or provider billing. No Cloudflare, Atlas, production or research endpoint was contacted. Fixed expiry, heartbeat, conservative five-second natural-cleanup criterion and six-case stopping rules remain unchanged.

## Shutdown and preservation

The controller exited and cleared its watchdog. No browser/context/fixture had been created. The single boot-bound stop was **NOT ATTEMPTED - NO VERIFIED BOOT**; no guessed or owner-log-derived boot was used. Local `HOSTED_EXECUTION_APPROVED` was restored **false** in the wrapper's `finally`. The owner was immediately instructed to suspend only `phdq-f6-direct-api-d4df6c21` and confirmed Suspended, supplying the startup logs above. No follow-up provider/runtime request was sent.

At execution shutdown, remote enable configuration was preserved: suspension did not mean its environment variable was rewritten to false. Resources/credentials awaited cleanup then; deletion and logical retirement are now recorded in the final cleanup update above. The redacted local Render export retains its non-secret disabled setup values. Source defaults and the application real-time foundation remain off.

Restricted evidence directory: `.artifacts/feature-6-direct/d4df6c21/`. Retain `attempt.json`, `evidence.jsonl`, `execution-approval.private.json`, `execution-summary.private.json`, `render-owner-startup.private.json`, one-time expiry receipt, publication/offline receipts, configuration/manifest and source fingerprints. Ledger SHA-256: `6126a7a993894b34cdfaaa37565fc15fa8d5f4e2668131fe99d8bdd11cd3a81f`. The consumed attempt remains permanently closed regardless of unused time or budgets.

The source package, published commit and branch remain intact. Only local results/handoff notes and private lifecycle records were updated after execution; original published handoff bytes remain in the pinned commit. No tests, builds, source correction, ticket implementation, dependency change, extra resource, commit or push followed the stop.

## Recommended next action and combined cleanup instructions

**Verdict:** direct SSE remains untested. Strict first-request readiness encountered two unsolicited unauthorized requests. Review existing Render health/request configuration and any already-available sanitized access evidence to determine their origin before approving another experiment or a revised experimental admission design. Do not silently ignore/subtract traffic, weaken guards or automatically repeat this run. Production direct-client IP trust remains a separate security gate.

Keep the service Suspended during results review. When cleanup is approved, the owner should:

1. Open only `phdq-f6-direct-api-d4df6c21`, verify service ID `srv-dcood9avcj2c7395lm80`, and delete that temporary Web Service through its Settings. Never delete the workspace or production services. This experiment has no Pages/Atlas resource to delete.
2. Confirm deletion of that exact ID/name and unchanged production resources. Preserve the experimental Git branch, source package, consumed journal, fingerprints and all local evidence.
3. Only after that confirmation, authorize retirement of its two client/control keys. The established local procedure replaces usable values in this run's `config.private.json` and `render.private.env`, preserves structure/non-secret metadata, records before/after hashes and scoped residual checks, and updates the private manifest. Do not retire another run's credentials or erase measurement records. Logical retirement cannot guarantee physical erasure of storage, memory, history, snapshots, external copies or provider retention.

These were the cleanup instructions issued at execution closure. Their completion is recorded separately in the final cleanup update and private retirement receipt above; original measurement evidence is unchanged. No additional resource or experiment is authorized by this report.

**Help & Guide impact:** none; no application behavior changed. This consolidated report, local handoff closure and private evidence/manifest document the outcome.
