# Mapping and durable provenance

The implementation follows the [approved collection mapping](../mission-1/03-migration-mapping-and-design.md) and `src/database/research-scope.ts`. It deserializes raw BSON without numeric promotion, adds only the assigned ownership fields, and inserts without Mongoose defaults/timestamp hooks. Verification reads server BSON and compares every transformed document byte-for-byte; field order, missing/null distinctions, BSON types and all existing fields are covered.

| Collections                                                                                                                                | Only research-record additions                  |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------- |
| `weekly_plans`, `goals`, `roadmap_levels`, `research_skills`, `skill_categories`, `skill_tree_state`, `supervisors`, `supervisor_meetings` | Bound BSON ObjectId `workspaceId`               |
| `focus_sessions`, `xp_transactions`, `daily_activity`, `achievements`                                                                      | Bound BSON ObjectIds `workspaceId` and `userId` |

Root ObjectIds, `weekId:taskId`, goal/objective mappings, checkpoint IDs and immutable generations, category/prerequisite IDs, skill evidence/proficiency history IDs, meeting/document/action IDs and links, focus UUIDs/durations/application receipts, XP source tuples, activity dates/event IDs and achievement unlock snapshots remain unchanged. Historical beneficiary ownership is explicit; no historical author/actor is invented. No ordinary portable restore, roadmap replacement, reward evaluation or initialization service is used to migrate.

## Existing workspace control

The existing destination control `_id` and workspace binding are retained. Its expected revision `r` is compared and advanced once to `r+1`; source `_id: 'writes'` and source revision are not copied as operational control. The existing allowed initialization shape becomes `{templateVersion:1,source:'restore',initializedAt:committedAt}`. Later authenticated initialization requests therefore preserve the imported journey instead of creating duplicate defaults.

The only new persistent-field proposal is the optional native `_application_control.migrationReceipt` subdocument. It is written **only in owned rehearsal databases in Mission 2**. No application DTO/model/index change or persistent DDL is applied. Existing control reads and revision updates tolerate the native provenance field, as verified through the synthetic authenticated application.

Receipt fields are version/mapping version, run ID, preview digest, source and predecessor destination fingerprints, source/predecessor revisions, bound user/workspace IDs, committed time, outcome and HMAC signature. Data, initialization, revision and receipt commit together. The private signed preview retains original control bytes and exact baseline/catalog fingerprints; the receipt is not an unbounded duplicate dataset or new collection.

Compensation retains the control row, restores its predecessor initialization/other control fields, advances revision to `r+2` and replaces the receipt with a signed `rolled_back` outcome, timestamp and rollback ID. It does not erase replay history or lower versions. Reexecution after compensation refuses; another real attempt would require a new reviewed plan and receipt-state decision.

No auth user/identity/session/token/workspace/membership record is written by the engine. Ordinary synthetic application tests intentionally exercise their own authentication and research flows afterward; those later effects are distinct from migration. Source data and indexes are read-only inputs.

## Index policy

The CLI reuses the existing compiled `CORE_INDEXES`/`ACTIVITY_INDEXES` contract and checks ordered keys, uniqueness and partial predicates. Full catalogs also bind versions, collection options/UUIDs and TTL definitions. Existing workspace natural keys and user/workspace reward/day/achievement keys are compatible. Global focus-session UUID and one-active-timer-per-user constraints are checked across destination scopes. Root ID collisions are checked across all workspaces. Any collision or incompatible index refuses; there is no regeneration, merge or index replacement during migration.
