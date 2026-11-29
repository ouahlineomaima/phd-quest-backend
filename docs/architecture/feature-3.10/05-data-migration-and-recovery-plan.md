# Data migration, backup and recovery plan

**No migration or restore was executed in Stage A.** This plan requires separate approval before any ownership/index/data change. Registration must never adopt unowned research, and no authenticated global fallback may expose the legacy database during transition.

## Current backup evidence

[BACKUP_SECTIONS, lines 47–75](../../../src/modules/backup/persistence/interfaces/backup.interface.ts#L47) enumerates twelve research sections; `_application_control` is excluded. [BackupService.validate/export/preview, lines 27–84](../../../src/modules/backup/business/services/backup.service.ts#L27) validates schemaVersion 1, timezone, counts and graph/history invariants, converts legacy objectives deterministically during restore and preserves actual records on export. [BackupRepository.data/prepare, lines 81–177](../../../src/modules/backup/persistence/repositories/backup.repository.ts#L81) normalizes ObjectIds/dates, strips root edit versions and rotates operational editor/Focus ownership tokens on restore. [replace, lines 179–194](../../../src/modules/backup/persistence/repositories/backup.repository.ts#L179) globally deletes every research section before inserting its prepared records inside one guarded transaction. [restore, lines 86–121](../../../src/modules/backup/business/services/backup.service.ts#L86) verifies explicit confirmation, digest, revision and writable replica-set support before replacement.

Compatibility includes old six-section backups, optional Focus/meeting/skill sections, the original 12-level roadmap plus additive Preparation Camp, immutable checkpoint-generation references, identity-less unverified historical links, manual timer state, fresh edit tokens and unified-goal provenance. Missing optional data initializes according to existing rules. The 20 MiB upload limit is not a proof that every accepted backup fits a future hosting tier's transaction/memory budget.

## Current inventory and ownership ambiguity

The audit baseline contains 13 collections and 134 root records: 2 plans, 20 goals, 13 roadmap levels, 30 XP entries, 14 daily activity rows, 14 Focus sessions, 8 achievement rows, 1 supervisor, 0 meetings, 6 skill categories, 24 skills, 1 tree marker and 1 operational control. Embedded tasks/events/checkpoints are not separate collections. No real user/account/workspace identifier is stored. See [02](02-ownership-and-persistence-matrix.md) for schema/index detail.

Additional read-only observation at `2026-11-29T00:06:08.070Z`: 45 embedded tasks, 30 completion events, 23 goal-task links, 10 Weekly Goals and 10 legacy/unrestricted Research Goals, 13 checkpoints, 35 skill associations and 10 objective migration mappings. No active timer, identity-less skill checkpoint link or unavailable skill activity source was observed. The current pure version-1 schema/reference/history validator accepted an in-memory projection of the twelve research sections. This did not save an export file, initialize the app, execute a migration, or prove backup restoration; isolated recovery remains a future migration prerequisite.

A human must specifically designate the authenticated account and its personal workspace for adoption. Do not infer that identity from registration order, local Windows identity, supervisor email, goal title, browser timer metadata or email in an exported file. The future designated account's verified stable ID and destination workspace must be part of the reviewed migration plan. Historical actors are unknown unless separately established; approval can assign personal-progress beneficiary ownership without inventing who performed every historical action.

## Future migration sequence and gates

1. Keep the legacy database private/offline from any public authenticated release. Deploy no fail-open compatibility reader. Establish a maintenance window for ownership/index changes; stop writes deliberately at that future stage, not during this audit.
2. Inventory counts, raw/semantic fingerprints, indexes, revision, active timers and every reference family. Detect orphaned task/goal/category/prerequisite/supervisor/checkpoint references, legacy unverified generations, deterministic goal migration conflicts and retired IDs. Report exact conflicts without private notes in logs. Do not create a migration record yet.
3. Export a complete pre-migration version-1 research backup plus a privileged operational recovery snapshot that preserves index/operational state. Retain protected copies and checksums. Research JSON alone is not a full future identity-system disaster-recovery backup.
4. Prove recovery in an owned disposable environment with the matching old release and with the new migration/validator. Verify source IDs, every timestamp/reference, XP/activity/unlocks, current timer anchors and initialization markers. Never test this by restoring into the real database.
5. Establish the specifically designated verified account, its personal workspace and OWNER membership through secure provisioning. Do not seed a second default map into the legacy data. Reconcile newly provisioned empty template instances versus adopted instances through an explicit reviewed adoption mode; do not silently overwrite either graph.
6. Generate a dry-run plan binding source fingerprint, designated account/workspace, exact affected collections, field changes, index changes, conflicts and expected counts. Preserve existing root IDs, task slugs, checkpoint UUIDs, source IDs and historical completion/reward state on in-place adoption. Assign required user/workspace ownership and label legacy attribution explicitly; avoid fabricated `createdBy`, device or validation facts.
7. Obtain explicit migration approval for that exact plan. An old Stage A approval is insufficient. Recheck source snapshot and destination authorization/provisioning state before executing; a stale inventory blocks execution.
8. Add ownership fields, revised singleton representation and migration metadata under an idempotent versioned operator process. All real research belongs to the selected workspace; personal activity additionally belongs to the selected beneficiary. Keep existing timestamps, running/paused anchors and history. Do not create task events, award XP, evaluate new achievements, replay time applications, pause timers or reinterpret old checkpoint links.
9. Validate every scoped graph invariant and duplicate candidate key before index replacement. Build the scoped compound/partial indexes from [02](02-ownership-and-persistence-matrix.md#proposed-index-changes), then remove obsolete global natural-key indexes only under maintenance. Retain global `_id` and UUID uniqueness. Fixed SkillTreeState becomes a workspace-keyed singleton with an explicit mapping; no arbitrary global marker reuse across workspaces.
10. Switch to fail-closed scoped code and production schema validation requiring ownership for normal records. Do not leave nullable ownership queries such as `workspaceId = requested OR workspaceId missing`. Quarantine unresolved legacy rows outside customer-readable query paths; do not guess their destination.
11. Verify counts, graph integrity, all original business fields, XP/activity/achievement fingerprints, timer continuity, scoped uniqueness and no cross-user access. Verify unchanged authentication records except separately intended provisioning and explicit operational revision/epoch changes. Replay a migration preview: no duplicate ownership, data, rewards or research initialization should be proposed.
12. Test recovery/rollback against isolated copies before ending maintenance. Obtain acceptance, then allow public access only after Stage F isolation/security gates. Migration completion does not authorize cloud publication by itself.

The current dataset is small, but do not assume an unbounded future migration fits one transaction. At implementation time choose a single transaction when measured safe; otherwise maintain offline access restrictions and a deterministic checkpointed staging/cutover procedure. Never expose partially owned collections. Source-defined schema validation/index changes and data updates require coordinated rollback, not just reverting the application binary.

## Workspace backups versus operational recovery

| Boundary             | Personal workspace backup                                                                                           | Operational backup                                                                               |
| -------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Caller               | Authenticated OWNER, active personal workspace; restore requires recent reauthentication and confirmation           | Separately authorized infrastructure operator                                                    |
| Read scope           | Workspace research plus that owner's personal activity only                                                         | Explicit deployment/database recovery scope                                                      |
| Auth data            | Exclude users' credentials, auth identities/tokens/sessions, rate limits, cookies, CSRF/OIDC material and secrets   | Encrypted, tightly restricted operational recovery only; never a user download                   |
| Operational metadata | Exclude write fences, restore epochs, timer owner tokens and edit tokens; preserve meaningful timer anchors/history | Preserve what is required for recovery, with a policy to invalidate auth sessions after recovery |
| Write scope          | Replace only the authorized destination's allowlisted research sections; inject trusted owner scope                 | Explicit maintenance replacement under a separate procedure                                      |
| Revision             | Workspace-bound preview proof and restore epoch; unrelated researchers' writes do not invalidate it                 | Explicit cutover/recovery state, never a customer-provided counter                               |

First release restricts user backup/restore to personal workspaces. Future shared exports must not automatically include other members' private activity or confidential notes. Do not implement shared backup policy now. Personal JSON is not encrypted merely because it excludes auth tokens; warn users through the future product flow only where actionable, and keep downloads private/no-store.

## Legacy version-1 import and identity remapping

Existing v1 files have no ownership. Treat all ownership-like upload fields as untrusted: reject unsupported fields or remove them through a documented version-specific parser, then assign user/workspace exclusively from the authorized destination. Continue validating original history/relationships and the conservative checkpoint-identity policy. A future version-2 export can describe scope semantics without granting authority; version 1 remains an import adapter. Do not silently reinterpret v1 data as global operational restore.

MongoDB root `_id` values remain globally unique. Importing the same file into workspace B after workspace A cannot preserve all its root IDs unchanged in the same collections. Also, SkillTreeState's fixed global ObjectId and Focus session UUIDs collide. Normal workspace restore therefore needs a complete graph remapping step, distinct from in-place ownership adoption:

1. Validate the original v1 graph and apply deterministic legacy objective conversion before remapping, so generated goal/source identities are included.
2. Build a typed map for each `(entity type, source identity)` to a new destination identity. Use a persisted preview plan/nonce or a collision-checked deterministic destination namespace; include user for personal Focus UUIDs. The reviewed digest binds every map entry and authorized destination. Retry behavior must be stable, and a detected collision blocks rather than overwrites a foreign record.
3. Remap all root ObjectIds, plan IDs in XP/activity/provenance, category and prerequisite IDs, goal IDs in checkpoints/meetings/maps, original goal/source-plan references, and fixed singleton IDs. Preserve canonical week dates and task slugs; their logical `weekId:taskId` source keys are now protected by workspace-scoped predicates/indexes.
4. For a cross-workspace clone, generate destination checkpoint UUID generations and consistently remap only already identity-verified references to those UUIDs. Identity-less or unavailable historical references stay unverified/unavailable; do not upgrade them by public ID or title. Same-instance recovery policy must explicitly preserve or remap the complete graph as a unit.
5. Remap Focus session UUIDs and related application identities, keep running/paused state and timestamp anchors, and rotate all operational ownership/editor tokens. Do not recompute elapsed completion or replay applied minutes. Reject conflicts with a different active timer already owned by the same user in another workspace rather than auto-stopping it.
6. Validate the fully remapped graph and schema, then replace only destination predicates inside one scoped transaction. Every deletion, insert, bulk operation and reference check must be scoped. Export/restore/re-export in A and B must prove semantic equivalence independently and unchanged foreign fingerprints.

Internal object IDs need not be a user-visible contract, but all cross-references must remain equivalent. Public historical task source identities and reward idempotency must survive. Existing in-place ownership migration preserves IDs wherever possible; restore cloning has a verified collision reason to remap. No remapping algorithm is implemented here.

## Rollback and acceptance

Retain old release, pre-migration backup, operational snapshot, reviewed identity map and index definitions outside Git. On failed cutover keep public access closed; restore into an isolated environment first, verify recovery and select the deliberate rollback procedure. Never remove MongoDB volumes, restore a test fixture to real data, drop a real database, or edit XP history to force consistency. A schema/index rollback must account for duplicate dates/codes that become valid only after multiple workspaces exist; returning to an unscoped old release is unsafe after public multi-user writes.

Acceptance requires verified designated ownership, no dangling/cross-workspace live references, preserved legacy unavailable references, exact business histories, unchanged XP/streaks/unlocks, continuing timer anchors, scoped concurrency and restore, idempotent replay and a successful isolated recovery. Missing or ambiguous records block adoption rather than getting assigned to the first registered account.

## Stage A preservation evidence

Baseline: direct MongoDB snapshot at `2026-11-28T23:36:22.592Z`, operational revision **433**, 13 collections, 134 root records, 30 indexes. The audit captured SHA-256 hashes of ordered serialized records, collection counts, ownership-field counts and exact index definitions. Temporary snapshots contain hashes/metadata, not raw research content. No API export/restore or app initializer was invoked.

Final snapshot: `2026-11-29T00:07:20.633Z` (UTC). **All 13 collection counts and ordered-record SHA-256 fingerprints match the baseline, all 30 index definitions match, and the operational revision remains 433 → 433.** This includes XP ledger, Focus history, daily activity, roadmap/skill/meeting state, goals, plans and operational control. No concurrent research change was observed within this comparison window. Allocated storage/cache statistics are capacity observations, not preservation invariants.

| Collection             | Root records | Record fingerprint | Index definitions |
| ---------------------- | ------------ | ------------------ | ----------------- |
| `_application_control` | 1            | unchanged          | unchanged         |
| `achievements`         | 8            | unchanged          | unchanged         |
| `daily_activity`       | 14           | unchanged          | unchanged         |
| `focus_sessions`       | 14           | unchanged          | unchanged         |
| `goals`                | 20           | unchanged          | unchanged         |
| `research_skills`      | 24           | unchanged          | unchanged         |
| `roadmap_levels`       | 13           | unchanged          | unchanged         |
| `skill_categories`     | 6            | unchanged          | unchanged         |
| `skill_tree_state`     | 1            | unchanged          | unchanged         |
| `supervisor_meetings`  | 0            | unchanged          | unchanged         |
| `supervisors`          | 1            | unchanged          | unchanged         |
| `weekly_plans`         | 2            | unchanged          | unchanged         |
| `xp_transactions`      | 30           | unchanged          | unchanged         |

Both repositories had no tracked source/configuration/dependency changes before documentation staging. Only these eleven Markdown deliverables are included in the audit commit; no temporary scripts, database contents, backups or dependency artifacts are committed. Services remained running and were not restarted by the audit. No auth/workspace records, schemas, indexes, research data or settings were changed. Builds/integration/browser/load tests and actual recovery/deployment experiments were not run; only source/AST/link/format checks, read-only metadata/hash queries and the in-memory pure validator were performed.
