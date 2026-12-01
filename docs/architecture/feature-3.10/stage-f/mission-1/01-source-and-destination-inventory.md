# Fresh source and destination inventory

Initial pinned snapshot completed **2026-12-01 11:36:14.227 UTC**. Recovery snapshot completed 11:38:45.964 UTC; final retained preservation snapshot completed 11:45:46.707 UTC. These are fresh Mission 1 observations, not Stage E baseline assumptions. Private manifests contain per-record/collection SHA-256, BSON identifiers, catalog definitions and snapshot timestamps.

## Actual collections and schemas

| Source collection      | Records | Actual identity and fields preserved                                                                                                                                                               | Future scope      |
| ---------------------- | ------: | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| `weekly_plans`         |       2 | ObjectId root; string `weekId`; embedded task `id`, date, status, title/description, estimates, actual minutes, completion dates; objectives/details, retired IDs, goal mappings and edit versions | Workspace         |
| `goals`                |      20 | ObjectId root; manual state/dates; `linkedTaskIds` composite strings; contextual week/level and historical migration provenance                                                                    | Workspace         |
| `roadmap_levels`       |      13 | ObjectId root; numeric level 0-12, independent preparation camp, year/title fields; checkpoint IDs, immutable generation UUIDs, goal references, evidence and validation state                     | Workspace         |
| `skill_categories`     |       6 | ObjectId root; order, archive state, edit version                                                                                                                                                  | Workspace         |
| `research_skills`      |      24 | ObjectId root; string category/prerequisite IDs; associations and checkpoint generations; embedded evidence/proficiency-history IDs and timestamps                                                 | Workspace         |
| `skill_tree_state`     |       1 | Existing fixed template ObjectId; initialization/edit state                                                                                                                                        | Workspace         |
| `supervisors`          |       1 | ObjectId root; profile/archive state                                                                                                                                                               | Workspace         |
| `supervisor_meetings`  |       0 | Inspected schema: supervisor/goal IDs, generation-aware checkpoint refs, documents, embedded action IDs, task links, phases and edit versions                                                      | Workspace         |
| `focus_sessions`       |      17 | ObjectId root; session UUID; composite task ref; historical timer state/durations and application receipt fields                                                                                   | User + workspace  |
| `xp_transactions`      |      34 | ObjectId root; task-completion source type/source ID, amount, award time and plan/week/task metadata                                                                                               | User + workspace  |
| `daily_activity`       |      16 | ObjectId root; local date string, counts, first/last times and event IDs/source/plan/task/time                                                                                                     | User + workspace  |
| `achievements`         |       8 | ObjectId root; code, unlock timestamp and historical snapshots                                                                                                                                     | User + workspace  |
| `_application_control` |       1 | String `_id: 'writes'`, revision 468; special transformation, not a research copy                                                                                                                  | Workspace control |

Total: **143 root records, 13 ordinary collections, 30 indexes** including `_id` indexes. Collection options are empty objects. All populated research roots use BSON ObjectId; embedded IDs/composite references remain strings and dates remain BSON Date. Empty meeting collection observations come from the actual model/catalog, not invented sample documents. Private observed-schema and raw BSON artifacts retain actual fields/types without publishing research content. No source row has `userId` or `workspaceId`.

Destination `phd_quest_auth_dev`: **33 records, 21 ordinary collections, 54 indexes**. All twelve research collections are empty. Other records are:

| Collection              | Records |
| ----------------------- | ------: |
| `auth_users`            |       3 |
| `auth_identities`       |       4 |
| `auth_sessions`         |       6 |
| `auth_tokens`           |       4 |
| `auth_rate_limits`      |      10 |
| `workspaces`            |       2 |
| `workspace_memberships` |       2 |
| `_auth_development`     |       1 |
| `_application_control`  |       1 |

Counts at these snapshots happen to agree despite rate-window turnover; counts alone do not prove preservation. Destination control is a BSON ObjectId row scoped to the selected workspace, revision **2**, `journeyInitialization.source: 'empty'`. This existing intent must be transformed explicitly, not inferred from empty counts.

## Destination identification and confirmation

Exactly one candidate satisfies all checks together: active verified user, both password and Google identity records joined by immutable user ID, active OWNER membership, PERSONAL workspace whose `createdBy` matches that user. It has zero research and a consistent workspace control row. Other users/workspaces exist and must remain untouched. No email-only lookup, account creation, owner adoption or assignment was performed.

The ACL-restricted artifact root documented in [recovery evidence](02-backup-and-restore-verification.md#retained-artifacts) contains `destination-confirmation.private.ejson`: immutable user/workspace/membership/identity-record IDs, creator, role/status/type, credential/fence versions, revision and dataset fingerprints. Its current SHA-256 is `64072628341d90e340d99a964377472ba8172e8deac0d2dc1b2111b8acab63d1`. This digest is an evidence binding, not authorization.

For Mission 3, regenerate the proposal after fresh inventory. The user must review the IDs locally and explicitly confirm the selected personal workspace and new manifest digest. The administrative tool must require that approved file and digest, rejoin all immutable records, and reject any changed binding, nonempty research, inconsistent ownership, conflicting identity or ambiguity. No private IDs belong in Git/chat and the Mission 1 proposal must not silently become execution approval.

## Relationships, timers and progress

Inspection checked task uniqueness within plans, composite task links, objective/goal mappings, checkpoint/goal links, skill categories/prerequisites and cycles, embedded evidence/history IDs, generation-aware checkpoint references, meeting/action links, focus task references, reward receipt uniqueness, daily event uniqueness and count consistency. Current relationship defects: **0**; historical missing/identity-less-reference observations: **0**. Meetings are empty, so their populated-data integrity remains a rehearsal case. Cross-collection provenance is preserved even where it describes history rather than a live edge.

Research root `_id` collisions against destination: **0**. No active focus session in either database; all 17 source focus sessions are stopped and have application receipts, totaling **254 applied minutes**. The timer check includes active-slot, running/paused and unfinished records. No timer command or duration adjustment was issued.

Fresh source progress baseline: 45 tasks (34 completed, 11 pending); 20 goals (15 active, 5 completed), eight linked-task goals with percentages 0% x2, 75% x1 and 100% x5. There are 13 checkpoints, one with linked goals. XP is **145** over 34 immutable receipts; daily history has 16 days; achievements have six unlocked of eight. Applying the existing streak algorithm as of **2026-12-01, Africa/Casablanca** gives current/longest streak **16/16**, with no activity on that comparison date. Midnight/timezone-sensitive comparisons must freeze the same clock and timezone later; this observation is not a daily-work mutation or a promise of future streak values.

## Index compatibility and actual runtime

Source natural uniqueness uses week, roadmap level, reward source, activity date and achievement code; destination extends these with workspace and, for activity, user ownership. Source focus has globally unique `sessionId` and one active workspace timer; destination retains global session uniqueness and uses a partial unique one-active-timer **per user across workspaces**. Skill-state and application-control uniqueness are workspace-scoped. Destination personal-workspace creator and membership user/workspace constraints already exist. Full ordered definitions, partial filters, TTL settings, versions and collection UUIDs are in the private catalogs; [mapping](03-migration-mapping-and-design.md#index-and-schema-policy) defines collision gates. No persistent index transition is currently necessary.

Initial and final Docker inspection: existing auth backend 3100 and rs0 MongoDB were healthy/running; original frontend 4200/backend 3000 and Mailpit were stopped. No start/stop/rebuild/recreate command was issued. Native frontend 4300 is the Stage E reference; no browser launch or native process change was performed here. Future maintenance must inspect states again rather than assume this observation remains true.
