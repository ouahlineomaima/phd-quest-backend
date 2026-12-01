# Runtime restoration, manual acceptance and rollback readiness

## Verified execution and runtime

The authorized transaction committed 142 research records. Before restart, strict verification passed for source, transformed research BSON, identifiers, relationships, domain progress, credentials, identities, memberships, workspaces and unrelated data.

Only the existing `phd-quest-auth-auth-backend-1` container was started. No recreation/rebuild was needed; application source did not change. Native authenticated frontend 4300 was retained. Direct backend health and frontend/proxied health return **HTTP 200**; direct/proxied unauthenticated `GET /api/goals` return **401**. Backend health identifies `phd-quest-auth`; it is a reachability check, not by itself a database-integrity test.

Postrestart read-only database verification captured **2026-12-01 17:34:35.793 UTC** passed for all 142 records, source, ownership, control revision 3, BSON/IDs/relationships/progress, protected accounts/credentials/identities/memberships/workspaces, and 30 source/54 destination indexes. The other workspace remains empty. Two existing sessions renewed only activity/expiry/update timestamps; three normal rate-limit counters appeared. Session security fields remain unchanged. Exact whole-auth-database equality is not claimed after runtime activity.

Original backend/frontend and Mailpit remain stopped, with restart policy `no`; MongoDB/rs0 and its persistent volume remain running/intact. No source fallback or restart of legacy writers is enabled. The recovery folder remains unchanged. Source/global revision and historical XP/streak/focus/achievement data remain intact.

No permanent user was impersonated or session copied for HTTP checks. Existing browser-session touches are routine runtime effects, not new credentials or research writes. Accepted Mission 2 authenticated API/browser isolation tests are reused; actual user-controlled authenticated UI acceptance below remains pending.

## Stop: READY FOR MANUAL ACCEPTANCE

Open **http://localhost:4300** and check without editing research:

1. Use the original permanent account. Confirm the migrated dashboard/history (145 historical XP), weekly plans/tasks, goals, preparation camp/roadmap, skills, supervisor and focus history match your work.
2. Log out and log in again; confirm the same journey remains available.
3. Use the second account, preferably a separate browser profile. Confirm its independent workspace does not display the migrated journey. Do not initialize/reset it for this check.
4. Report approval or discrepancies before new task completions, timer applications or other research edits.

These UI checks are **PENDING**, not passed by the operator. Normal user-controlled login/logout may create session/rate records; that is distinct from research mutation. Only after user approval should the authenticated app be designated the daily app and Mission 3 finalized. No Mission 4 work starts automatically.

## Rollback readiness, not permission

A separately authorized real rollback would require a fresh receipt-bound `confirm-rollback` decision. Migration approval does not authorize rollback. The existing guarded scope-only compensation retains source/accounts/other scopes and advances revisions monotonically; later research work or altered imported records refuses compensation.

Do not restore an old authenticated database snapshot over either account or new work. Preserve later work and seek a reconciliation decision if compensation is refused. Persistent restore/drop/cleanup restrictions remain unchanged. No real rollback has been executed.
