# CLI and safety contract

Use Node 24 satisfying the repository engine, existing dependencies, the compiled `dist-auth` application contracts and the existing local rs0 replica set. The CLI does not load `.env.auth` or call providers. Set only the explicit local `MIGRATION_MONGODB_URI` connection shown in the [runbook](06-mission-3-execution-runbook.md).

| Command              | Effect and guard                                                                                                                                                                   |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `create`             | Creates a new UUID rehearsal pair only after proving both namespaces absent; writes a restricted local ownership proof before/after creation.                                      |
| `restore`            | Verifies every retained backup checksum and restores both backups into that proof-owned pair; refuses nonempty collections or persistent names.                                    |
| `prepare-inspection` | Creates a local read-only proof for the two existing persistent databases; writes no database marker or ownership field.                                                           |
| `inspect`            | Pinned read-only snapshot of the exact two persistent databases into restricted local evidence.                                                                                    |
| `preview`            | Read-only validation, counts, transformations, relationship/timer/conflict report, account binding and signed plan. Supports proof-owned rehearsal or persistent read-only proof.  |
| `confirm`            | Signs an explicit matching rehearsal destination plus preview digest; local file only. Persistent confirmation is disabled.                                                        |
| `execute`            | One guarded majority transaction into the proof-owned rehearsal destination; persistent names rejected before any database mutation.                                               |
| `verify` / `status`  | Verify committed data/provenance or resolve a matching not-applied/compensated rehearsal state; no writes.                                                                         |
| `rollback`           | Guarded scope-only compensation in a proof-owned rehearsal destination; refuses later research changes.                                                                            |
| `cleanup`            | Validates both exact owned names, replica-set identity, collection UUIDs and marker proofs before dropping only that registered pair. No prefix cleanup or persistent restoration. |

Mutation names are exactly `phd_quest_f2_source_<32 lowercase hex>` and `phd_quest_auth_test_<32 lowercase hex>`. Source ownership uses `_migration_owner`; destination reuses the application's existing `_test_owner`, enriched with the proof hash, role, database name and version. Reusing this marker preserves the existing startup collection allowlist. Cleanup/restoration have no live-mode option. An arbitrary UUID-looking name without matching proof is insufficient.

MongoDB has no database-level UUID used here. Namespace identity is bound to rs0's immutable replica-set ID, exact database name, proof-marker collection UUID and the complete collection UUID/catalog set. A persistent read-only proof instead uses each existing `_application_control` collection UUID; it never marks or adopts source data. Recreated/replaced namespaces or a changed cluster invalidate the binding.

## Private files and signed decisions

All CLI output paths must be in an existing restricted directory below this worktree's ignored `.artifacts/`. Windows ACLs must be protected and limited to the current Windows user and SYSTEM; POSIX directories must deny group/other access. Private inputs are read there, output files refuse overwrite, and proof updates are flushed. Secrets, raw documents and immutable account IDs are never printed by the CLI. Standard output contains aggregate counts/status/error codes only. Preserve private proof/HMAC keys, manifests and decision files for verification/compensation; they are not committed.

Explicit binding requires user, workspace, membership, password-identity and Google-identity record IDs. The CLI joins those immutable records and verifies active/verified user, both provider methods, PERSONAL workspace creator and active OWNER membership. No email-based inference, registration ordering or owner creation occurs.

Preview mapping version 1 binds the run, namespace identities, immutable selection, full record/catalog fingerprints, source revision, destination revision, prior control bytes and transformations. HMAC-SHA256 and a separate digest detect changes; confirmation must match the exact binding and digest. Fresh execution previews expire after 30 minutes. Verification/status/compensation may inspect an older signed plan but require its durable receipt and exact current scoped state. Missing/altered/foreign/expired/stale evidence refuses execution.

## Transactions and operational limits

The preflight requires empty target research, valid existing ownership, compatible ordered indexes, no root/global focus ID collisions, no current graph defects, a valid legacy/scoped control and no active/paused/unfinished relevant timer. Historical identity-less/replaced checkpoint references remain preserved and unverified warnings; they are never guessed. Current retained source has no such warning.

Snapshots use one majority-pinned session across both databases, with catalog reads before/after and ordered compound-index keys in signatures. A migration is limited to 10,000 research records and 16 MiB source BSON, with a 45-second work deadline, 10-second maximum commit time and majority durability. Oversized work refuses rather than partially batching. All inserts, initialization, scoped revision and signed receipt commit atomically. No external side effects occur in a transaction or retry.

Fresh independent source/destination snapshots immediately before commit detect changes outside the transaction's pinned view. The scoped control compare-and-set serializes ordinary writers and competing migrations. A privileged writer can still race after the final read; future real execution requires stopped/drained APIs and exclusive database administration, not a claim that snapshot isolation alone prevents source edits.

Unknown commit acknowledgements are resolved through matching durable provenance and complete verification. They are never blindly reexecuted. If status cannot be established, stop with `AMBIGUOUS_COMMIT_REQUIRES_STATUS` or `AMBIGUOUS_ROLLBACK_REQUIRES_STATUS`. A CLI error after a potentially committed operation is not evidence of rollback; inspect status first. Matching replay is a verified no-op, while altered/compensated/later-work states refuse.
