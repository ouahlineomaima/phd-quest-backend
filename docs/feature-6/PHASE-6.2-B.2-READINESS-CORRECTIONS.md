# Phase 6.2.B.2 - successor readiness diagnostics

27 December 2026. **Local corrections verified; stop for review.** The successor is an isolated source copy at `test/feasibility/direct-cancellation-successor/`. Permanently closed run `957ebd06`, its original harness/fingerprints, published branch/commit and private evidence are unchanged. No fresh hosted identity, credential, expiry, resource, activation, publication or application change was created.

## Targeted changes

| Successor file                     | Change                                                                                                                                                                                                                                                                                                                                                                                                            |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `readiness.cjs`                    | Strict finite/safe/nonnegative integer counters; Boolean halted/enabled flags; named failed predicates; one allowlisted rejection record, maximum 2 KiB, persisted before throwing. Persistence/size/I/O failure throws fixed `DIAGNOSTIC_PERSISTENCE_FAILED` without raw fallback or retry.                                                                                                                      |
| `runner.cjs`                       | Actual response parser delegates to shared identity/counter validation. Diagnostics include a fixed phase, expected controller/server counts, valid counters/flags and failed predicate names. Raw errors, headers, bodies, configuration, arbitrary strings and credentials are excluded. Trusted boot assignment occurs only after successful full readiness validation. Ledger write failures remain terminal. |
| `server.cjs`                       | Documents that serialized statistics include the current request reservation but exclude its own response body bytes. Accounting order, routes and budgets are unchanged. CLI refuses this preparation-only successor.                                                                                                                                                                                            |
| `run.public.json`                  | Marks preparation-only status and closed-parent lineage. Inherited identity/origin fields are reference metadata, not approval to reuse the old run.                                                                                                                                                                                                                                                              |
| `source.cjs`, `source.public.json` | Separate successor payload list/fingerprints; original public manifest is untouched.                                                                                                                                                                                                                                                                                                                              |
| `readiness.test.cjs`               | Focused regressions only; no original cancellation/browser suite repeated.                                                                                                                                                                                                                                                                                                                                        |

`settings.cjs`, `timing.cjs`, browser client, fixture and HTML are byte-identical copies. The original harness remains at `test/feasibility/direct-cancellation/`. Neither hosted entry point can execute this successor: both refuse `SUCCESSOR_PREPARATION_ONLY` before network/fixture/credential work. The controller additionally rejects it when called programmatically. No original config is loaded or retargeted.

The strict first-request assumption remains intact. Counters are not reset, baselines are not subtracted and unexpected traffic is not exempted. A legitimate controller request can still be rejected if another HTTP request has already reached that boot. The correction makes this rejection diagnosable; it does not assert that such traffic caused the closed attempt.

## Validation actually performed

**PASS - five modified JavaScript syntax checks; nine targeted tests, approximately 648 ms total. No failures or reruns.**

1. Real loopback first `/ready` through HTTP, bounded parser, reservation, strict guards and trusted identity assignment. Wire snapshot reports `requests=1`, `reservedBytes=16384`, `bodyBytes=0`; live body accounting increases after serialization.
2. Prior loopback traffic produces exactly one sanitized rejection with named request-count/unexpected predicates, no retry, stream or trusted boot assignment.
3. All nine numeric counters reject eight invalid forms each (72 cases), including negative/fractional, NaN/infinity, strings, null/missing and unsafe integers. Boolean flag and active-count types reject invalid values.
4. Individual reservation/request/byte/expected-count/unexpected/halted predicates fail closed; a correctly typed halted stop remains permitted.
5. Malformed secret-bearing fields and large unknown payload fields are omitted from diagnostics. Fixed phases, valid numbers/flags and expected counts remain readable; ordinary and maximum safe-integer records fit the independent 2 KiB cap.
6. Real append-to-directory I/O failure and simulated remaining evidence-cap exhaustion yield one failed persistence attempt and fixed terminal error, with no fallback write or altered prior evidence.
7. Invalid/oversized JSON, foreign run/boot and runtime readiness failures retain one safe diagnostic; no trusted boot is assigned.
8. Real loopback rejected readiness with a failed diagnostic writer stops after its request, with no retry, remote stop or boot assignment.
9. Preparation-only entry refuses even an approval-shaped argument before fetch; original cancellation classifier bytes and all capacity/timing constants remain unchanged.

Loopback fixtures used fixed, test-only synthetic bearer strings and temporary local log files under the new restricted successor validation directory. They are not new hosted experiment credentials. No browser, hosted request, six-case cancellation campaign, application test/build or dependency install was run. Owned loopback listeners closed after tests; synthetic test records are retained without touching historical cleanup/evidence.

## Evidence and next gate

Original branch remains `experiment/f6-direct-957ebd06` at `4aa11bf5f4abfd06ecaa746bff05c72eb0e316d2`; original bundle remains `61c588040d5ed8b38aee915f56298fd867e500363473f8284c5c191ba723cc51`. Preservation snapshots and local validation receipt are in restricted `.artifacts/feature-6-direct-successor/`, outside the closed run directory. Historical evidence/expiry/keys, existing branch references, both repository indexes and application diffs remain preserved. Nothing was committed or pushed.

The exact rejected statistics from `957ebd06` remain unavailable. These diagnostics do not retroactively establish its root cause or any hosted cancellation result. Production direct-IP trust remains unresolved; the real-time foundation stays disabled.

**Readiness:** targeted diagnostic corrections are ready for owner review. A fresh hosted experiment is not configured or executable. It requires separate approval, a fresh identity/profile and credentials, newly pinned successor fingerprints/publication, isolated resources/quotas and an unused journal; never reopen or extend `957ebd06`. Existing request/byte/evidence limits, six-case matrix, five-second criterion and immediate stopping rules remain unchanged.

**Help & Guide impact:** none; only isolated experimental diagnostics and this report changed. No user-facing application behavior changed. Stop for review.
