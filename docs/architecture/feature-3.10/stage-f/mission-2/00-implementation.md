# Stage F, Mission 2 - Offline migration implementation

Mission 1 is approved. This mission implements and rehearses the approved mapping; it does not authorize a real cutover. **Persistent migration, compensation, restore and cleanup writes remain hard-blocked.** No public endpoint, startup adoption, dependency, repository or application behavior was added.

## Implementation

`scripts/research-migration/` contains the standalone administrative CLI, namespace/ownership checks, pinned snapshots, graph/index/binding inspection, lossless transformation, transaction/provenance/compensation engine, verified-backup restoration and restricted private-file handling. These administrative scripts use the existing driver and compiled ownership/index/progress contracts; no Nest feature controller or new service architecture is needed. Build `dist-auth` before using the CLI.

The accepted eight workspace research collections and four user/workspace activity collections are copied without changing root/embedded IDs, dates, receipt history or research versions. Existing destination control is transformed explicitly. Auth users, credentials, identities, workspaces and memberships are untouched. No operational account/membership fence increments are necessary in this offline implementation: exclusive writers are a mandatory prerequisite, with exact account/binding rechecks before commit. This selects the no-account-change option within Mission 1's optional fence proposal.

Local implementation/test commit: **`fd3100e`** (`feat/auth-stage-b`). No push occurred. The documentation closure is committed separately; no frontend source changes were made.

New package commands are `migration:rehearsal`, `test:migration` and `test:migration:browser`. Only CLI/test/quality configuration and sanitized backend documentation change. The authenticated frontend application is unchanged; its production build is exercised by the isolated browser harness.

## Acceptance matrix

| Requirement                           | Actual result     | Evidence                                                                                                                                                                            |
| ------------------------------------- | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F2.1 Administrative tool              | PASS              | Offline CLI; persistent execution/rollback/cleanup blocked; proof-owned namespace tests.                                                                                            |
| F2.2 Read-only preview                | PASS              | Command-monitoring proof of no mutation; real read-only preview; immutable bindings, signatures, staleness/timer/conflict refusal.                                                  |
| F2.3 Ownership transformation         | PASS              | All 142 research records compare byte-for-byte after only approved ownership additions; control transformed; auth untouched.                                                        |
| F2.4 Transactional execution          | PASS              | Majority transaction, partial-read protection, per-step fault injection, independent freshness checks and concurrent execution serialization.                                       |
| F2.5 Provenance                       | PASS              | Signed receipt commits with data/control, replay is a no-op, tampering/compensated receipt refuse.                                                                                  |
| F2.6 Isolated rehearsal               | PASS              | 176 restored records/84 indexes; all 84 retained artifact checksums; complete CLI workflow and synthetic-only application testing.                                                  |
| F2.7 Failure/rollback                 | PASS              | Namespace, decision/data/timer/concurrency failures, ambiguous acknowledgements, guarded compensation and later-work refusal.                                                       |
| F2.8 Functional/security verification | PASS              | 61 passing test entries (56 cases and five parents), synthetic API and actual desktop/mobile Angular workflows.                                                                     |
| F2.9 Mission 3 runbook                | PASS (documented) | Exact rehearsal/read-only commands, fresh recovery/maintenance/confirmation gates and blocked real-execution sequence. Actual Mission 3 execution remains PENDING and unauthorized. |

**READY FOR MISSION 2 REVIEW.** No blocker remains within this mission's implementation/rehearsal scope. Both builds, auth compilation, scoped lint, formatting and documentation/diff checks are recorded in the verification reports. Future real migration is not marked passed.

See [CLI safety](01-cli-and-safety-contract.md), [mapping/provenance](02-migration-mapping-and-provenance.md), [rehearsal evidence](03-rehearsal-verification-report.md), [failure/rollback checks](04-failure-and-rollback-verification.md), [functional/security checks](05-functional-and-security-verification.md) and the [Mission 3 runbook](06-mission-3-execution-runbook.md).

## Limits and authorization

The tool is a local administrative utility for an operator with database access and restricted evidence storage. Its HMACs detect altered plans/receipts and bind an explicit local decision; they do not replace OS access control, administrator exclusivity or the user's migration approval. Snapshot isolation is not a cross-database source-write lock.

Real-data preview is read-only and supported using existing control-collection UUIDs. Its proof cannot authorize confirmation or execution. Real execution has no CLI/environment override; Mission 3 requires a separately approved, narrowly reviewed execution-only gate. Never relax the restore/cleanup guards to enable that gate. Fresh cutover backups, off-host recovery protection, configuration/key availability, immutable destination approval, timer resolution and approved maintenance remain pending. Mission 3, deployment, merge and push are not authorized.
