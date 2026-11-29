# Mission 1 verification and handoff

2026-11-29. **READY FOR MISSION 2 WITH EXTERNAL VALIDATION PENDING.** This is a bounded core persistence/authorization foundation, not completed Stage D or a public research API. Google/Resend live verification remains pending. There is no new architectural approval blocker for Mission 2.

## Execution and results

Node 24.22.3 and existing dependencies were used. Tests explicitly select the existing local replica set through the seed `mongodb://127.0.0.1:27017/phd_quest_auth_test?replicaSet=rs0&directConnection=true`; the owner helper creates UUID disposable databases, proves ownership and cleans them. No mutation test uses `phd_quest` or the persistent authentication database.

| Check                                                                | Result and counting policy                                        |
| -------------------------------------------------------------------- | ----------------------------------------------------------------- |
| New Mission 1 unit tests                                             | 7 individual cases passed                                         |
| New Mission 1 Mongo integration                                      | 19 individual cases passed, plus 2 parent groups; Node reports 21 |
| Complete Stage B unit regression                                     | 16 individual cases passed                                        |
| Complete Stage B integration regression                              | 27 individual cases passed, plus 3 parent groups; Node reports 30 |
| Complete Stage C unit regression                                     | 8 individual cases passed                                         |
| Complete Stage C integration regression                              | 18 individual cases passed, plus 3 parent groups; Node reports 21 |
| Existing core contracts/planning/goal period/meeting time regression | 11 individual cases passed                                        |
| Existing XP/streak/timezone/task DTO rules                           | 4 individual cases passed                                         |
| Backend build                                                        | PASS                                                              |
| Dedicated auth build                                                 | PASS                                                              |
| Backend lint, including new database/core/test paths                 | PASS                                                              |
| Repository formatting check                                          | PASS                                                              |

The final combined auth/workspace/Mission 1 run reported 102 passing cases including parent groups and the then-six Mission 1 unit cases. The final seven-case unit file was subsequently rerun after adding the persistent auth-dev namespace refusal test. Distinct final coverage is **110 individual cases plus 8 parent groups**, not 118 independent scenarios. No final failures, skips or cancellations. Early test fixture/composition failures were corrected before the successful runs; they are not counted as passes. An initial failed test initialization left a runner open; only that positively identified runner/child was stopped, and its disposable database was cleaned by the owner helper.

Representative reproduction after both builds:

```powershell
$env:AUTH_TEST_MONGODB_URI='mongodb://127.0.0.1:27017/phd_quest_auth_test?replicaSet=rs0&directConnection=true'
node --test --test-isolation=none test/research-isolation/unit.test.cjs test/research-isolation/integration.test.cjs test/research-isolation/concurrency.test.cjs test/auth/unit.test.cjs test/auth/integration.test.cjs test/workspaces/unit.test.cjs test/workspaces/integration.test.cjs
node --test --test-isolation=none test/plans/planning-rules.test.cjs test/plans/unified-goals.test.cjs test/meetings/time.test.cjs test/contracts/domain-contract.test.cjs test/progress/rules.test.cjs
```

No frontend build/browser suite was run because the frontend is unchanged and the brief excludes frontend work. No live Google or Resend delivery test was executed. Legacy integration programs whose completion, achievement, timer, backup/import or old bootstrap dependencies belong to Mission 2 are explicitly deferred in [the handoff](03-mission-2-handoff.md); none was disabled or counted as passed. Full combined application/frontend regression is Mission 3.

## Concrete security evidence

The integration composition uses actual controllers, actual Stage B/C guards, actual domain services/repositories and actual replica-set transactions. Two users independently create the same week, chapter, category and skill structures. Cases cover parent task scope; local task composite resolution; foreign goal/category/prerequisite/supervisor/task/checkpoint references; scoped summary joins; no-owner invisibility; trusted payload assignment; duplicate natural keys; scoped bulk replacement/delete; independent revisions; stale quoted If-Match rejection; no side effects on failed writes; and injected rollback of both data and revision.

Five deterministic race cases use synchronization promises instead of sleeps: session revocation, credential epoch change, account disabling, membership invalidation, and writer-first ordering. A change committed before the writer's fence causes transaction retry and 401/403 with no domain call or revision. Writer-first can commit before revocation; retained context then fails its next write. Unit reflection checks every registered research route's ordered guards, known permissions and mutation CSRF policy. Mongo verifies all 13 actual secondary index definitions. No default roadmap/skills or activity collections appear in test startup.

## Acceptance matrix

PASS applies to the stated implemented scope; later dependency chains are listed explicitly rather than described as completed workflows.

| Requirement                                | Status | Evidence / boundary                                                                                                                                                            |
| ------------------------------------------ | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| D-M1-01 Ownership classifications          | PASS   | Stage A nine workspace/four user-and-workspace contract; core schema and activity-contract unit checks                                                                         |
| D-M1-02 Required trusted ownership         | PASS   | All eight root schemas validate missing workspaceId as required; actual creation persists trusted ObjectId                                                                     |
| D-M1-03 Embedded parent ownership          | PASS   | Scoped parent task/checkpoint/action operations; no independent task owner; foreign parent mutation denied                                                                     |
| D-M1-04 Scoped natural-key uniqueness      | PASS   | Mongo workspace-first index definitions, equal week/level structures across users, duplicate week rejection                                                                    |
| D-M1-05 Activity contracts                 | PASS   | Documented four deferred schema/index contracts; active focus uniqueness remains user-wide; no physical activity activation                                                    |
| D-M1-06 Explicit repository scope          | PASS   | Missing scope rejected before query; service calls carry server context; no legacy/global fallback                                                                             |
| D-M1-07 Filter/payload override prevention | PASS   | Conjunctive filter and owner-path unit cases; API owner-field rejection and trusted assignment                                                                                 |
| D-M1-08 Reachable persistence scoped       | PASS   | Scoped repository review, aggregate/lookup tests, bulk replacement/delete, cross-reference reads; deferred routes excluded                                                     |
| D-M1-09 Stage C reuse                      | PASS   | Route reflection plus actual authenticated HTTP cases execute existing guard chain                                                                                             |
| D-M1-10 Permission mappings                | PASS   | All registered core methods have recognized explicit metadata and session/CSRF policies; writer checks grants again                                                            |
| D-M1-11 Safe inaccessible errors           | PASS   | Foreign/nonexistent skill/plan/root responses match 404 semantics; invalid references disclose no foreign record                                                               |
| D-M1-12 Reference isolation                | PASS   | Task/goal/checkpoint/category/prerequisite/supervisor/action cross-links rejected; corrupt foreign category not joined/repaired                                                |
| D-M1-13 Independent revisions              | PASS   | Same natural keys, separate counters and concurrent A/B writes; reads/previews create no revision                                                                              |
| D-M1-14 Optimistic concurrency             | PASS   | Actual stale If-Match gives 409 and no revision; planner preview revision is scoped; final planning confirmation remains Mission 2                                             |
| D-M1-15 Transactional revalidation         | PASS   | Session/user/membership reads and fences inside domain transaction; retained revoked context cannot write                                                                      |
| D-M1-16 Revocation coordination            | PASS   | Four change-first races plus writer-first ordering use deterministic barriers                                                                                                  |
| D-M1-17 Atomic rollback                    | PASS   | Injected data mutation failure restores title and revision; failed foreign operations leave all research collections unchanged                                                 |
| D-M1-18 Weekly/task subset                 | PASS   | Scoped list/detail/description/context/projection and persistence components; activity-dependent confirmation/completion/history mutations deferred to Mission 2               |
| D-M1-19 Goal subset                        | PASS   | Scoped create/edit/task-derived progress and manual-state independence; complete/reopen/archive deferred to Mission 2                                                          |
| D-M1-20 Roadmap subset                     | PASS   | Local checkpoint-goal progress/link edits; scoped bulk persistence; validation/completion/import deferred to Mission 2, seed to Mission 3                                      |
| D-M1-21 Skill subset                       | PASS   | Custom category/skill/evidence/proficiency and associations scoped, summaries exclude foreign category; starter seed deferred to Mission 3                                     |
| D-M1-22 Supervisor/meeting subset          | PASS   | Scoped profiles/meetings/actions, foreign references/mutations denied, actual summary reads pass                                                                               |
| D-M1-23 Existing invariants                | PASS   | Core period/time/domain contract and XP/streak rule regressions; progress stays separate from manual completion; original history-dependent integration chains remain deferred |
| D-M1-24 Dependencies documented            | PASS   | Per-domain operation matrix and explicit Mission 2 caller/index/backup handoff; original bodies retained behind phase gates                                                    |
| D-M1-25 Runtime exposure safe              | PASS   | Port 3100 has auth/workspace/health only; test-only imports restricted; deferred HTTP routes return 404 and gated preview branches reject                                      |
| D-M1-26 Two-user verification              | PASS   | Actual replica-set actors with distinct personal workspaces; no fake research authorization/achievement provider                                                               |
| D-M1-27 Relevant checks                    | PASS   | Exact passing counts above, both builds, lint and formatting; unrelated frontend excluded; genuine Mission 2 integrations deferred                                             |
| D-M1-28 Real data/index preservation       | PASS   | All original research/history records and indexes preserved; first comparison exact; final concurrent new timer/revision activity documented below                             |
| D-M1-29 Original application usable        | PASS   | Research health and weekly-plan read HTTP 200; frontend HTTP 200; original three service identities/start times unchanged                                                      |
| D-M1-30 Auth/workspace compatibility       | PASS   | Complete 75-reported-case Stage B/C regressions and auth-dev namespace guard; public contracts unchanged                                                                       |
| D-M1-31 Production refused                 | PASS   | Existing production/configuration refusal tests; branch legacy main exits before app composition                                                                               |
| D-M1-32 Real database refused              | PASS   | Existing auth configuration tests refuse real research namespace; research DDL additionally requires owned UUID test namespace/marker                                          |
| D-M1-33 Existing boundaries                | PASS   | Same two registered backend worktrees, same branch and existing service composition; no added infrastructure/repository/worktree/branch                                        |
| D-M1-34 No migration/frontend/deploy       | PASS   | Canonical backend/frontend unchanged; no real ownership assignment, migration or deployment                                                                                    |
| D-M1-35 Mission boundary                   | PASS   | No Mission 2 business activation, Mission 3 default initialization/frontend integration or Stage E work                                                                        |
| D-M1-36 No merge/push                      | PASS   | Local commits only on feat/auth-stage-b; main and remote untouched                                                                                                             |

Deferred activity schema/index activation and complete activity-dependent workflows are **DEFERRED WITH JUSTIFICATION to Mission 2**; default initialization/full application integration are **DEFERRED WITH JUSTIFICATION to Mission 3**. They are not separate mandatory security checks marked deferred. No mandatory Mission 1 access-control or preservation requirement is waived.

## Preservation and runtime evidence

The fresh real database baseline was captured at **2026-11-29T12:20:11.232Z**, before implementation. The comparison at **2026-11-29T13:09:03.847Z** was exact: **13 collections, 134 records, revision 435**. Sorted record SHA-256 fingerprints, collection names/counts, ownership-field absence and every index definition matched, including complete stored relationships/history.

The final read-only snapshot at **13:19:35.017Z** observed concurrent activity in the original running application: **135 records, revision 438**. Only `focus_sessions` (14 to 15 rows) and the operational counter changed; all 11 other collection fingerprints and **all 13 collections' indexes** still match. The new focus record was created at 13:15:49.164Z and updated at 13:16:49.385Z, before the auth-container refresh. A separate read-only hash of the 14 focus records created before the baseline exactly matches the original focus fingerprint, proving those original records are unchanged too. This is additive concurrent timer activity, not a final all-record equality claim. No test or application write from this task targeted the real research database. Only metadata/hashes were saved to temporary files; no research record contents were exported or committed.

Original services remain healthy and retain these identities/start times:

| Service               | Container ID prefix | Started at UTC                 |
| --------------------- | ------------------- | ------------------------------ |
| Research backend 3000 | 5b93ecb904c0        | 2026-11-29T12:07:26.521059825Z |
| Frontend 4200         | 5b4779b11ada        | 2026-11-29T12:07:04.08501848Z  |
| MongoDB 27017         | 09faea062100        | 2026-11-29T12:07:03.553724332Z |

Existing Mailpit remains on 8025/1025 with its original identity/start time. Only the existing isolated auth service/image was refreshed: image `89e8e622aac3`, container `e8e3cb95b845`, started at **13:18:44.251468777Z**, healthy. No original research service or Mongo volume was restarted/replaced. Auth-dev snapshots at **12:56:48.202Z** and **13:19:06.766Z** match exactly across all eight collections' counts, fingerprints and indexes, including accounts, identities, workspaces and memberships. No research collections or copied private research records exist there. Disposable auth-test namespaces remaining: **0**. Temporary host Node processes remaining after checks: **0**.

Port 3100 retains GET health/current workspace and the existing auth routes: flow, register, login, email verify/resend, forgot/reset password, me, csrf, sessions, logout/logout-all, session revoke, reauthenticate, Google start/link/callback (subject to existing provider configuration). No research route is enabled. Current workspace without a session returns 401; goals returns 404. Branch `dist/main.js` is deliberately unusable; use the isolated auth entrypoint. Production remains refused.

## Git, limitations and readiness

Actual worktree: `D:\PhD\phd-quest\phd-quest-auth-stage-b`; branch `feat/auth-stage-b`, based on Stage C `c4a46b1`. Implementation/tests commit: **111fe17** (`feat(research): isolate core records and transactional writes by workspace`). The separate documentation commit hash and final clean working-tree check are recorded in the final implementation response. Commits remain local only. The canonical backend remains main at `99bc64d` and frontend main at `f6c800c`, both clean, with their pre-task worktree registrations unchanged.

The supported research composition remains test-only. Nothing here authorizes a real-data migration or enables a complete multi-user product. All deferred legacy callers must adopt explicit scope, actual providers and the transaction boundary before registration. One active timer per user and portable v1 backup/remapping remain Mission 2 requirements. Complete application integration and migration remain later gates. Stop after Mission 1; proceed only upon explicit acceptance.
