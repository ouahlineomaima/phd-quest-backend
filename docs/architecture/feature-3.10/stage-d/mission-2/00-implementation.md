# Mission 2 implementation

Stage D Mission 2 implements D3/D4 and the dependent core operations on `feat/auth-stage-b`, in the existing `phd-quest-auth-stage-b` worktree. Baseline: `83b73a3` after `111fe17`. The canonical backend and frontend checkouts are unchanged. Nothing is merged or pushed.

## Delivered boundaries

- Focus sessions, XP transactions, daily activity and achievements require immutable trusted `userId` and `workspaceId`. Every research activity query uses both. A narrowly scoped boolean active-slot check uses the authenticated user across workspaces; it returns no private session details.
- The existing `ResearchWriteService` coordinates session/account/credential and membership revalidation, authorization fences, scoped domain transactions and workspace revisions. Activity writes, completion, import and restore use this boundary; no parallel locking framework was added.
- Actual activity/achievement providers complete task completion/reopening, planning confirmation, history-sensitive deletion/rescheduling, goal transitions, checkpoint validation/level completion, roadmap replacement and synthetic objective-to-goal migration. Manual validation remains independent of calculated progress. Existing reward and calendar rules remain intact.
- The timer retains server elapsed time, device recovery, explicit pause/resume/stop, corrected duration and exactly-once application. An explicit discard endpoint retains measured history and prevents application. Logout and authentication expiration never pause research timers.
- Dashboard projections use scoped plans, goals, roadmap, skills, meetings, focus, XP, streaks and achievements in a snapshot transaction. Existing fields remain; focus, skill and meeting summaries are additive.
- Portable backup v1 validates the complete graph, remaps typed identities, assigns only trusted destination ownership and atomically replaces only that destination. Reviewed payloads bind to operation, user, workspace, login session and revision using signed proofs. Weekly and roadmap JSON formats are unchanged.

## Runtime and initialization limits

Existing research HTTP routes now require the Stage C session/workspace/permission guard chain and session CSRF for writes. `POST /api/focus-sessions/:id/discard` adds explicit history-preserving discard with `FOCUS_MANAGE` and optimistic edit validation. Existing backup/import/planning confirmation DTOs retain their `digest` field, which now carries the signed destination/session/revision proof. These routes are registered only in the disposable test composition.

Research controllers/providers and supporting indexes are assembled **only** through the owned disposable authenticated test composition. Port 3100 remains auth/workspace-only. The persistent auth-dev allowlist continues to reject research collections; production startup remains refused. No real ownership assignment, index migration, frontend integration or default journey initialization occurs.

Automatic collection/index creation remains disabled in research schemas. The test initializer checks the exact UUID namespace and ownership marker before any research DDL. It creates 13 research/control collections, 13 core supporting indexes and six activity supporting indexes. Synthetic legacy fixtures explicitly supply roadmap/locked achievement templates; these are test setup, not runtime initialization. Eligible achievements can be created by actual evaluation without seeding locked definitions.

## Verification adaptations

Historical integration programs now use actual authenticated services, repositories, guards and fences in owned databases. A test-only adapter supplies their trusted single-actor context and synthetic fixtures. Typed comparison normalization accounts for portable root/generation/session remapping while preserving assertions about text, dates, history and relationships. Programs are awaited Node test cases; no forced process exit is used to count unfinished assertions as passes.

Starter skill initialization and additive startup journey upgrade assertions remain explicitly deferred to Mission 3, with their original bodies retained. They are not counted as passing. See [verification evidence](02-verification-report.md) and the [Mission 3 handoff](03-mission-3-handoff.md).
