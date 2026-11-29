# Mission 2 verification

Date: 2026-11-29. Worktree `phd-quest-auth-stage-b`, branch `feat/auth-stage-b`, baseline `83b73a3`. Research verification uses actual MongoDB replica-set transactions in randomly named `phd_quest_auth_test_<UUID>` databases, ownership markers and two independently authenticated users. No real research records are fixtures.

## Reproduction and counts

Use Node 24 and installed locked dependencies. Set `AUTH_TEST_MONGODB_URI` to the existing local replica set with seed database name `phd_quest_auth_test` (for example `mongodb://127.0.0.1:27017/phd_quest_auth_test?replicaSet=rs0&directConnection=true`). The seed itself is never written.

```text
npm run test:research-isolation:mission2
npm run lint
npm run format:check
```

The mission command builds the backend and auth entrypoints before testing. `-- --no-build` is available only when both outputs already match source. It rejects external API overrides and invalid seed names. Test programs are awaited; no forced exit masks unfinished work.

Final mission command: **238 Node test entries: 218 individual cases passed, 18 parent groups passed, two individual cases skipped, zero failures/cancellations/todos**. Test execution took 313.875 seconds, following successful backend/auth builds. Scoped lint passed with zero warnings; the full repository formatting check and `git diff --check` passed. The existing `test:backup` runner was also exercised through `scripts/verify.mjs integration --suite=backup --no-build`: one awaited case passed; this duplicate execution is not added to the unique mission totals. Existing database runners now build auth output and derive the auth-test seed safely from the explicit test connection.

Earlier failed runs remain diagnostic evidence, not passing results. The two deliberately deferred cases retain their original assertions: explicit skill starter initialization and additive startup roadmap initialization. Both belong to Mission 3, are reported as skips, and do not count as passes. Full combined authenticated runtime/browser verification is also Mission 3; the unchanged frontend was not rebuilt.

The focused set covers Stage B authentication/OIDC mock validation, Stage C workspace contracts, Mission 1 isolation/fences, all Mission 2 tests, planning/import units, manual planning/unified goal migration, timer lifecycle/saved history, transactional task progress, backup, meetings, skills, goal/roadmap/import/connected progress and Preparation Camp compatibility.

## Acceptance matrix

| Criterion | Result                | Concrete evidence                                                                                                                                                                                                                                 |
| --------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M2-01     | PASS                  | Four schema contracts require immutable ObjectId owners; activity repositories use conjunctive both-owner predicates and trusted insert/upsert fields. Missing/foreign ownership tests deny access.                                               |
| M2-02     | PASS                  | `portability.test.cjs` compares live Mongo keys/uniqueness against all six activity indexes; Mission 1 checks all 13 core indexes.                                                                                                                |
| M2-03     | PASS                  | `timer.integration.cjs`, `focus.check.cjs`, `activity.test.cjs`: lifecycle, correction, device leases, history, apply and foreign mutation denial. Explicit discard test retains history and rejects application.                                 |
| M2-04     | PASS                  | Simultaneous different-user timers succeed; concurrent same-user starts have one winner; direct same-user/different-workspace insertion fails Mongo uniqueness.                                                                                   |
| M2-05     | PASS                  | Logout/reauthentication and eight-day authentication expiry leave the same timer running; concurrent duration applications add once; restored active timers pause.                                                                                |
| M2-06     | PASS                  | Independent XP/activity/streak and first-task achievement checks; real-provider achievement reconciliation verifies all eight conditions and immutable unlock dates.                                                                              |
| M2-07     | PASS                  | Transactional regression preserves first completion, zero rewards, concurrent receipt uniqueness, reopening/recompletion and rollback. Planning prevents history-sensitive moves/deletion. Restored receipts cannot reward again.                 |
| M2-08     | PASS                  | Planning, unified goals/migration, task transitions, manual goals, roadmap progression/import and connected-progress legacy assertions execute with actual scoped providers. No Mission 2 dependency gates remain.                                |
| M2-09     | PASS                  | Full graph test changes A's plans/goals/roadmap/skills/meetings/activity and compares B's complete dashboard and records unchanged. Repository joins remain scoped.                                                                               |
| M2-10     | PASS                  | Deterministic activity and actual restore races against session, membership, account and credential revocation; writer-first/revocation-first Mission 1 regressions. Failed operations preserve data/revision.                                    |
| M2-11     | PASS                  | Scoped exports contain only research sections; no ownership/auth tables/control records; focus tab tokens redacted. Two-user exports and strict field validation.                                                                                 |
| M2-12     | PASS                  | B's records/indexes/revision unchanged by A restore; injected failure after replacement rolls back all records and revision. Authentication security content remains unchanged apart from expected write fences/rate controls.                    |
| M2-13     | PASS                  | Pure typed map assertions plus actual complete skill/category/prerequisite/evidence/proficiency/meeting/action/checkpoint/goal/task/receipt graph round trips. Prose IDs stay literal; unverified and missing historical links remain unresolved. |
| M2-14     | PASS                  | Identical v1 file restores independently to A and B with disjoint root/session identities; repeated restore requires fresh preview and preserves semantic history.                                                                                |
| M2-15     | PASS                  | Old six-section, Focus-era, Meeting-era and current v1 files restore; legacy 12-level Preparation Camp compatibility retained. Empty workspaces validate without invented roadmap achievement evidence.                                           |
| M2-16     | PASS                  | Existing weekly JSON DTO/period/workload/import merge tests; repeated objective conversion; roadmap normalization, invalid cases, stale previews, concurrent import and non-roadmap preservation.                                                 |
| M2-17     | PASS                  | Proof unit tests bind operation/user/destination/session/payload/revision. Actual foreign/changed/stale/replayed confirmations reject; failed requests do not advance revisions.                                                                  |
| M2-18     | PASS                  | The bounded mission runner executes deferred business programs as awaited cases and the affected B/C/M1 regressions. Two initialization cases explicitly remain Mission 3.                                                                        |
| M2-19     | PASS                  | Backend and auth builds, scoped lint with zero warnings, complete repository formatting check and `git diff --check`.                                                                                                                             |
| M2-20     | PASS                  | Persistent 3100 health=200, research goals=404, unauthenticated current workspace=401. Source/test checks refuse persistent research initialization and production startup.                                                                       |
| M2-21     | PASS, exception noted | All 12 real research collection hashes, 137 total records and all 30 indexes unchanged. Operational revision/start times changed during recovery from an external Docker stop; details below.                                                     |
| M2-22     | PASS                  | All eight auth-dev collection hashes/counts and 22 indexes unchanged; six records before/after. No research collections added.                                                                                                                    |
| M2-23     | PASS                  | Both entrypoints reject production before DB connection; environment tests reject real DBs, invalid namespaces, weak keys and test issuer in dev. Owned marker/namespace DDL checks retained.                                                     |
| M2-24     | PASS                  | Existing branch/worktree, no dependencies/frontend changes/new persistent infra/real ownership migration; canonical checkouts clean; nothing merged or pushed.                                                                                    |
| M2-25     | PASS                  | Four Mission 2 documents, bounded findings-register evidence and explicit Mission 3 handoff; migration-stage labels corrected to Stage F.                                                                                                         |

## Read-only preservation evidence

Fresh baseline snapshots: real DB `2026-11-29T13:37:34.112Z`, auth-dev `13:37:35.535Z`. Final repeated post-work observations: real DB `18:05:15.687Z`, auth-dev `18:05:16.875Z`, matching the earlier `17:54` content/index observations. Helpers read sorted records inside a snapshot transaction and retain only collection counts, SHA-256 hashes, ownership-field counts, index definitions and metadata in the OS temporary directory. No private records are copied into the repository.

Real `phd_quest`: **13 collections, 137 records, 30 indexes** before and after. Every actual research collection (all 12) has an identical sorted-record hash, count and index definition. No ownership fields were assigned. The sole changed collection hash is `_application_control`: revision **442 → 444**.

The existing Docker containers were observed stopped during continuation, and the first DB connection failed before test setup. Starting the same existing containers restored service; there was no rebuild or replacement. The original backend's unchanged roadmap and achievement startup routines each use the historical global write helper, explaining the two operational revision advances despite unchanged research content. This is not evidence of identical uptime or revision; neither is claimed. No rollback of this legitimate operational revision was attempted.

All five original container IDs match baseline and are healthy. MongoDB still mounts `phd-quest_mongo_data`; no volumes were removed or recreated. Restart times are `17:37:14.914Z` backend, `17:37:16.076Z` frontend, `17:37:17.307Z` Mailpit, `17:37:18.833Z` auth backend, `17:38:19.293Z` MongoDB. Read-only HTTP checks return 200 on original backend health, frontend and auth health. Port 3100 research routes remain absent. Auth-dev retains all eight collections, six records and 22 identical indexes/hashes. Final administrative namespace inspection reports **zero remaining owned auth-test databases**; temporary test servers/processes have exited.

## Readiness

Local implementation history: `8980cea` (`feat(research): isolate activity and portable workspace data`) and `86cfc4b` (`test(research): verify scoped activity and portable restore graphs`). The separate Mission 2 documentation commit follows these on the same branch. Canonical backend `99bc64d` and frontend `f6c800c` remain clean and unchanged.

**READY FOR MISSION 3 WITH EXTERNAL VALIDATION PENDING**. All 25 bounded acceptance criteria pass, with the operational restart/revision exception explicitly recorded above. Live Google/Resend validation, authorized research initialization, complete authenticated runtime composition and full browser/security regression remain later work. Public release and real ownership/index migration remain gated. Nothing is deployed, merged or pushed.
