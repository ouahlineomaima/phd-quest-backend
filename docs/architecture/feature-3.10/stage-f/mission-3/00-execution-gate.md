# Mission 3 - Authorized execution and accepted cutover

The user explicitly authorized migration into the confirmed original permanent workspace, preservation of both accounts/source/history, and restoration of the authenticated app on port 4300. The subsequent instruction accepted local-only recovery and required leaving the recovery folder untouched. Migration committed on 2026-12-01 and stopped for manual acceptance. On **2026-12-01**, the user officially approved all 15 manual checks and authenticated cutover with no issues or additional feedback. **Mission 3 is closed; http://localhost:4300 is the approved daily application.**

Closure changes documentation only. Existing execution/recovery evidence is retained without fresh database inspection, tests, builds, provider flows, service changes or account/research mutations. Subsequent legitimate research activity can advance revisions and invalidate the original guarded compensation eligibility; the migration baseline is historical evidence, not a permanent writable-state invariant.

## Narrow execution gate

The CLI uses `confirm-real --authorization <private decision file>` followed by `execute`. Signed consent binds the exact fresh preview, immutable account/workspace/provider IDs, dataset fingerprints, verified backup/checksum/restore evidence, writer suspension and separately accessible configuration/keys. Existing default off-host requirements remain; an explicit signed `local-only-explicit-user-waiver` separately records the user's instruction, accepted same-host recovery risk and unchanged-folder requirement. It must set off-host verification false. It cannot claim a transfer occurred.

Persistent mutation is limited to the exact existing `phd_quest` -> `phd_quest_auth_dev` pair and existing control-collection UUIDs. Source ownership is never modified. Evidence hashes, consent and closed IPv4/IPv6 backend ports are checked before the transaction and before commit. The accepted snapshot/majority transaction, transformation and receipt mechanism is reused. Restore/drop/cleanup remain restricted to owned rehearsal namespaces.

Rollback requires distinct fresh receipt-bound approval; migration consent cannot authorize it. Later-work/revision/integrity refusal remains. No real rollback was executed.

## Targeted verification

The final gate run has **11 passing tests**, zero failures/skips/cancellations/todos, including the explicit local-only waiver and refusal of missing consent or false off-host claims. The earlier **one authenticated-encryption test** remains accepted: AES-256-GCM round trip, ciphertext tampering and overwrite refusal. These are separate runs, not a claimed combined rerun. Actual recovery archive authenticated decryption also passed.

Affected CommonJS syntax, scoped ESLint/Prettier and diff checks pass. No application TypeScript/frontend source changed, so accepted Mission 2 builds and its 61 passing test entries (56 cases/five parents) are reused. Full regression suites, provider flows and unaffected builds were not rerun.

Gate implementation: `19b8834`; explicit user-waiver policy: `1f8d12d`. Preparation documentation: `e226772`. All commits are local. Private IDs, records, keys, approvals, receipts and evidence remain ignored and outside Git.

See [recovery and authorization](01-recovery-and-authorization-gate.md), [final acceptance matrix](02-authorization-status.md), [user-validated manual acceptance](03-cutover-and-rollback-readiness.md) and [Mission 4 requirements-review handoff](04-mission-4-handoff.md). Mission 4 implementation remains unauthorized.
