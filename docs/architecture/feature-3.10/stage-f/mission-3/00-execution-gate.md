# Mission 3 - Preparation and authorization boundary

Missions 1 and 2 are approved. Only Mission 3 preparation and writer suspension have been authorized so far. **No real migration, rollback or cutover has executed.** The explicit real-migration and later manual-acceptance gates remain in force.

## Narrow execution gate

The CLI adds `confirm-real --authorization <private decision file>` and `confirm-rollback --authorization <separate private decision file>`. The decision must explicitly approve the exact signed preview, immutable destination IDs, both dataset fingerprints, fresh verified backup/checksum evidence, encrypted off-host verification and separately accessible configuration/keys. It must acknowledge suspended backends, prevented legacy restart and exclusive direct writers. Approval must be fresh; no environment variable or ordinary rehearsal confirmation enables real execution.

Persistent operations are limited to the exact existing `phd_quest` -> `phd_quest_auth_dev` pair and existing control-collection UUIDs. No source ownership marker is inserted. Reads/status use the existing read-only identity proof. Mutation rechecks authorization, file hashes, restored-backup evidence and closed IPv4/IPv6 backend ports before the transaction and before commit. The accepted transaction/receipt/transformation code is reused. Restore/drop/cleanup retain the original owned-UUID guard permanently; they cannot act on persistent namespaces.

Rollback authorization has a different purpose and must bind the committed receipt signature and a decision no earlier than commit. Migration approval cannot authorize it. Existing later-work/revision/data-integrity refusal remains unchanged. Ordinary workspace backup restoration is never the migration/rollback mechanism.

## Targeted verification

**10 targeted entries pass**, zero failures/skips/cancellations/todos: nine gate checks and one authenticated-encryption check. They cover exact names, explicit approval, immutable binding, stale/future decisions, writer/recovery prerequisites, altered evidence, tampered signatures, separate rollback consent and permanent restore/cleanup denial. Synthetic decisions are used; no test executes a real migration. AES-256-GCM round trip, ciphertext tampering and overwrite refusal pass. Actual preparation also verifies authenticated decryption of the complete staged recovery archive.

Only affected CommonJS files are syntax/lint/format checked. No TypeScript/frontend application source changed, so the accepted Mission 2 builds and application/rehearsal evidence are reused; complete Stage D/E/Mission 2 suites and provider flows are not repeated. Actual writer-port inspection confirms both localhost families closed on 3000/3100. A local administrator moratorium remains essential; port/snapshot checks do not revoke privileged MongoDB access.

Local implementation/test commit: **`19b8834`**. Affected-file syntax, ESLint, Prettier, documentation link/sensitive-value and diff checks pass. Preparation evidence seals 15 files with SHA-256 manifest `56b74016c62e87bf7f86130a9d2c3646538899ab795c9424b67027573ced16d3`; all 66 items across evidence, fresh backups and encrypted staging have only operator/SYSTEM access rules. No real receipt exists and the destination revision remains 2. Documentation is committed separately; nothing is pushed.

See [recovery evidence](01-recovery-and-authorization-gate.md), [current acceptance status](02-authorization-status.md) and [cutover conditions](03-cutover-and-rollback-readiness.md). Private identifiers, raw records, approvals, encryption key and signed evidence stay outside Git.
