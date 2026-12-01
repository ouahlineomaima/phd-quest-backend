# Approved daily application, manual acceptance and rollback limits

## Verified execution and runtime

The authorized transaction committed 142 research records. Before restart, strict verification passed for source, transformed research BSON, identifiers, relationships, domain progress, credentials, identities, memberships, workspaces and unrelated data.

Only the existing `phd-quest-auth-auth-backend-1` container was started. No recreation/rebuild was needed; application source did not change. Native authenticated frontend 4300 was retained. Direct backend health and frontend/proxied health return **HTTP 200**; direct/proxied unauthenticated `GET /api/goals` return **401**. Backend health identifies `phd-quest-auth`; it is a reachability check, not by itself a database-integrity test.

Postrestart read-only database verification captured **2026-12-01 17:34:35.793 UTC** passed for all 142 records, source, ownership, control revision 3, BSON/IDs/relationships/progress, protected accounts/credentials/identities/memberships/workspaces, and 30 source/54 destination indexes. The other workspace was empty at that snapshot. Two existing sessions renewed only activity/expiry/update timestamps; three normal rate-limit counters appeared. Session security fields were unchanged. Exact whole-auth-database equality is not claimed after runtime activity.

Original backend/frontend and Mailpit remain stopped, with restart policy `no`; MongoDB/rs0 and its persistent volume remain running/intact. No source fallback or restart of legacy writers is enabled. The recovery folder remains unchanged. Source/global revision and historical XP/streak/focus/achievement data remain intact.

No permanent user was impersonated or session copied for operator HTTP checks. Existing browser-session touches are routine runtime effects, not new credentials or research writes. Accepted Mission 2 authenticated API/browser isolation tests are reused; the user subsequently validated the authenticated UI checks below. Runtime facts above describe the recorded verification; documentation closure performs no new runtime probes or service changes.

## Manual acceptance: PASS - user validated

On **2026-12-01**, the user officially approved Mission 3 manual acceptance and authenticated application cutover: all 15 checks passed, with no issues or additional feedback.

| #   | Manual check                                               | Result                |
| --- | ---------------------------------------------------------- | --------------------- |
| 1   | Permanent account login                                    | PASS - user validated |
| 2   | Dashboard XP, streak and progress                          | PASS - user validated |
| 3   | Weekly plans, tasks and completion history                 | PASS - user validated |
| 4   | Goals, associations and validation status                  | PASS - user validated |
| 5   | Roadmap levels and checkpoints                             | PASS - user validated |
| 6   | Skill Tree, proficiency and linked activities              | PASS - user validated |
| 7   | Supervisors and meeting history                            | PASS - user validated |
| 8   | Focus session history and actual durations                 | PASS - user validated |
| 9   | Achievements and unlock history                            | PASS - user validated |
| 10  | Logout and login continuity                                | PASS - user validated |
| 11  | Second Google account login                                | PASS - user validated |
| 12  | Independent second workspace                               | PASS - user validated |
| 13  | No original-account research visible to the second account | PASS - user validated |
| 14  | Logout from the second account                             | PASS - user validated |
| 15  | Successful return to the permanent account                 | PASS - user validated |

**http://localhost:4300 is the user-approved daily application**, using authenticated backend 3100 and the permanent account's migrated workspace. The prior pre-acceptance research-write hold has ended; legitimate daily research can proceed. Keep legacy writers stopped and source/recovery artifacts preserved. No Mission 4 work starts automatically.

Normal user-controlled login/logout can create/revoke/touch session and rate records. These are authorized account-use effects, distinct from unintended credential/identity/membership changes. The earlier independent Google signup was user-authorized and predates migration. Documentation closure neither performs account actions nor changes research.

## Rollback readiness, not permission

A separately authorized real rollback would require a fresh receipt-bound `confirm-rollback` decision. Migration approval does not authorize rollback. The existing guarded scope-only compensation retains source/accounts/other scopes and advances revisions monotonically; later research work or altered imported records refuses compensation.

The verified revision-3 snapshot is the historical migration baseline. Subsequent legitimate task completions, timer applications, edits and other research writes can change records/revisions and invalidate guarded compensation eligibility. Manual acceptance does not guarantee that compensation remains possible, and no fresh eligibility check was run for closure. Never discard or overwrite later work to make an old receipt eligible.

Do not restore an old authenticated database snapshot over either account or new work. Preserve later work and seek a reconciliation decision if compensation is refused. Persistent restore/drop/cleanup restrictions remain unchanged. No real rollback has been executed.
