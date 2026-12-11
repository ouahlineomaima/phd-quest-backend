# Review 05B.2 — Flexible roadmap

## Model and compatibility

One workspace-owned `roadmap_state` document stores `modelVersion: 2`, ordered `{id, title, order}` years and a monotonic `nextLevelNumber`. Levels remain in `roadmap_levels`; checkpoints remain embedded. The default still contains Preparation Camp plus twelve research chapters over three years.

Level Mongo IDs, public checkpoint IDs and existing checkpoint UUIDs survive upgrade. Years receive UUIDs; levels receive `phase`, `yearId` and append `order`. Preparation has no year and always displays as Level 0. `displayNumber` and `yearNumber` are read projections. Persisted `levelNumber` is an immutable legacy alias, never a dynamic display index. Deleted aliases are never reused; imports allocate fresh research aliases. New goal context and Skill Tree/meeting links also capture the level root ID. Legacy unqualified checkpoint links remain unverified; replaced generations remain unavailable (AUD-007).

Unique workspace/state, workspace/legacy-alias and partial workspace/year/order indexes enforce ownership and position. Limits: 20 years, 200 research chapters, 100 checkpoints per chapter and 100 linked goals per checkpoint. Empty years and empty setup chapters are valid. At least one required checkpoint and validation of every required checkpoint are necessary for completion. The last required checkpoint cannot be deleted or demoted. Existing required checkpoint history and evidence protect its definition; completed chapter structure is immutable.

Appending to an earlier year is refused when it would precede current/completed research in a later year. No reordering is supported. Preparation/current/completed chapters cannot be deleted. Future chapter/checkpoint deletion checks evidence, validation history, goal contexts/links, Skill Tree and meeting references, including relevant unverified links. Deletion never cascades. After all chapters complete, appending requires explicit activation of the next chapter. Goal progress never validates or unlocks a chapter.

## APIs and authorization

- `GET /api/roadmap/structure`: model version, revision, ordered years, enriched levels and limits. Existing roadmap reads include stable IDs and display numbering.
- `POST /api/roadmap/commands`: `{revision, command}`. Commands are strictly whitelisted: setup, add/rename year, add/edit level, add/edit checkpoint, link goals, validate checkpoint, complete level. Each command uses stable `yearId`, `levelId` and/or `checkpointIdentity` as appropriate.
- `POST /api/roadmap/commands/preview` and `/confirm`: delete year/level/checkpoint; signed workspace/session/revision-bound preview, dependency blockers, explicit `confirmation: "DELETE"` and transaction-time revalidation.
- `POST /api/roadmap/migration/preview` and `/confirm`: explicit upgrade inventory, source fingerprint and signed proof. Confirm requires `UPGRADE ROADMAP`.

All mutations use the shared transactional authorization and workspace revision guard. Checkpoint validation requires `CHECKPOINT_VALIDATE`; management/linking/completion require `ROADMAP_UPDATE`. Migration additionally requires goal, skill and meeting mutation permissions. Import/restore retain their existing permissions and signed previews. Stale edits fail with a conflict and retain frontend drafts for explicit refresh/review. Numeric mutation endpoints refuse V2 workspaces; numeric reads retain legacy-alias semantics.

## Import, backup and recovery

`docs/contracts/roadmap.v2.example.json` demonstrates the V2 planned-content format: ordered file-local years and preparation/research phases. File-local year IDs are mapped to fresh UUIDs at replacement; no runtime IDs, relationships, evidence or progress may be imported. V1 twelve/thirteen-level files remain readable. Replacement creates fresh level/checkpoint identities, resets validation, clears checkpoint goal links and preserves goals, tasks, rewards and historical achievements. Goal chapter contexts block replacement until explicitly detached; they are never retargeted using a new displayed number.

Research backup V2 adds a single `roadmapState` section. The updated reader accepts V1 and V2 files, including the existing disclosed Preparation Camp conversion for twelve-level backups. V1 conversion runs only during explicit restoration. Restoring remaps root IDs, year IDs, checkpoint generations and all qualified internal references together; unverified links stay unverified. Current task, history, XP, streak and ownership validation remains in force. Default initialization writes V2 atomically; choosing an empty workspace seeds no chapters. Existing legacy data is never upgraded on read or server startup.

Research migration/recovery inventories include `roadmap_state`, and graph inspection validates V2 topology and stable goal contexts. Existing private recovery artifacts are retained verbatim. Historical signed transfer receipts remain evidence of their original tool version; do not replay consumed authorizations with changed tooling.

## Eventual production upgrade — not executed

1. Deploy the compatible frontend/backend together after acceptance. Keep original research/recovery sources intact. Coordinate a quiet period for the target workspace; end active timers normally. No migration is run at boot or deployment.
2. With the owner's normal session, export a fresh full backup. Encrypt it using the existing restricted recovery tooling, verify decryption/checksum and restore it into a reserved isolated test database. Preserve the accepted local-only recovery limitation unless separately changed.
3. Call migration preview for that workspace. Review inventory, model version and fingerprint. Unexpected topology, missing Preparation Camp, dangling goal context or contradictory historical fields are blockers requiring explicit investigation. No repair or historical identity inference is performed.
4. Confirm once with the fresh revision/fingerprint/digest and `UPGRADE ROADMAP`. The transaction preserves every original field and checks integrity before commit. A changed revision/fingerprint aborts. Record the result; a rerun on V2 is a no-op.
5. Re-export and verify IDs, relationship resolution, evidence/dates, progression, XP, streaks and achievements, then perform owner acceptance. Resume other writers only after verification.

Application rollback alone is unsafe after flexible edits. Use the retained compatible version and an explicitly approved guarded backup restore/recovery procedure. Workspace restore remaps identities by design; physical point-in-time recovery needs separate approval and writer exclusion. Never erase V2 fields in place or replay a research transfer. Subsequent legitimate work makes old recovery baselines stale.

## Local verification

Focused authenticated integration: `AUTH_TEST_MONGODB_URI` must point to the explicit local `phd_quest_auth_test` seed. Run `node --test test/research-isolation/flexible-roadmap.test.cjs` after `npm run build:auth`. The harness reserves random owned databases and refuses personal/production URIs.

`node scripts/ux-demo/roadmap-upgrade.cjs` accepts no overrides: it proves the existing synthetic demo marker, exports an encrypted backup, verifies decryption and isolated restore, then upgrades only `phd_quest_ux_demo` through the guarded API. Existing artifacts are never overwritten. Re-running after upgrade is read-only. This helper is not a production migration launcher.

### Executed verification — 2026-12-05

- Canonical authenticated backend build, configured lint and formatting checks: PASS.
- Focused integration: 12/12 Node test results (11 scenarios plus their parent). Includes concurrent edits, signed deletion/replay guards, renumbered relationships, no-op migration, unchanged metadata validation, future planning and V1/V2 restore/import.
- Synthetic recovery: AES-256-GCM encryption, authenticated decryption/checksum and isolated restore: PASS. In-place demo upgrade preserved every original research field; XP, activity, achievements and focus history were unchanged.
- A further full V2 restore into an owned test database preserved all section counts, Skill Tree progress and meeting checkpoint resolution. The source remained read-only.
- Demo inventory after fixture cleanup: 3 weekly plans, 25 XP entries, 13 activity days, 13 chapters, 1 roadmap state, 11 goals, 8 achievements, 8 focus records, 2 supervisors, 3 meetings, 6 skill categories, 24 skills and 1 skill-tree state.

Only isolated synthetic databases were migrated/restored. Existing personal databases, production and prior recovery material were not modified. No deployment, transfer, push or automatic migration was performed. Existing local-only recovery limitations remain; no off-host verification is claimed.

## Review 05B final terminology refinements

User-facing validation messages and new template/example descriptions use Level; stable checkpoint IDs, command contracts and stored research are unchanged. The historical first-level achievement definition remains unchanged for strict backup compatibility. Achievement read/evaluation responses project the updated description without modifying persistence or unlock history. The owned UX demo backup/export validation and research fingerprints passed after this change. No migration or real research write was performed.

## Accepted release status

All Feature 3.13 reviews are user accepted locally; [final acceptance](FINAL-ACCEPTANCE.md) supersedes earlier pending notes. [UPGRADE.md](UPGRADE.md) adds the startup DDL rollback boundary and coordinated production release steps. No production conversion was executed by consolidation.
