# Mission 2 handoff - Offline implementation proposal

**Mission 1 ready for review; Mission 2 is not authorized.** Stop here until the user explicitly approves the next mission. Stage E remains accepted, including its bounded Docker/Mailpit exception. No migration, owner assignment, persistent DDL, merge, push or deployment has been performed.

## Verified starting point

- Existing backend `phd-quest-auth-stage-b` (`feat/auth-stage-b`), application baseline `9eeb81c`; frontend `phd-quest-frontend-auth-stage-e` (`feat/auth-stage-e`), baseline `d5ba8a7`. Reuse them; no new repository/infrastructure/dependencies. This mission changes backend sanitized documentation only.
- Source: 13 collections, 143 records including legacy control, 30 indexes, revision 468; all hashes unchanged throughout Mission 1. Twelve research collections contain 142 records to copy under the proposed transformation.
- Destination: 21 collections, 33 records, 54 indexes, three users/two workspaces; one immutable verified Google/password personal OWNER candidate, no research, control revision 2 and `empty` intent. Preserve all unrelated users/workspaces. Current identity proposal is evidence, not execution approval.
- Both database backups and isolated restores passed. All 176 original records matched raw BSON, original types/document IDs/options and 84 indexes; recreated collection UUIDs are expected. Proof-owned temporary databases remaining: zero. See [recovery artifacts and checksums](02-backup-and-restore-verification.md#retained-artifacts).
- No active focus sessions, current relationship defects, historical unresolved-edge observations or root-ID collisions were found. Future data can change all of these; inspect afresh.
- The live auth backend continued normal counter/session expiry maintenance. Three final missing rate rows have provable TTL expiry. Do not claim byte-identical entire auth database or attribute a particular request to the user without evidence.

## Proposed implementation scope, only after approval

Implement a dedicated offline plan/execute/status/verify/compensate administrative command inside the existing backend. It must require immutable private binding/plan manifests, default to read-only, preserve IDs/raw fields and use one guarded destination transaction. Add only the reviewed optional provenance receipt on existing workspace control; use the existing initialization shape and scoped revision. Explicitly enumerate any monotonic auth/membership fence increments; do not change credentials/providers/sessions or create owners.

Build targeted owned-database rehearsals using the verified recovery snapshots and synthetic edge cases, never persistent namespaces. Cover [acceptance criteria](06-acceptance-criteria.md): full BSON transformation/graph/progress, existing-account/other-workspace preservation, nonempty/collision/timer refusal, transaction fault injection, replay/uncertain commit, no duplicate rewards/focus application/defaults and guarded rollback including later-work refusal. Keep scripts/configuration private when they contain bindings or snapshots; commit only sanitized tool code, fixtures and documentation after separate authorization.

No application endpoint, frontend owner chooser, global adoption hook, read-time seeding, portable-restore migration, broad refactor or new dependency is needed. Do not implement future cutover automatically when the tool becomes available.

## Real-cutover gates still pending Mission 3

1. User approval of Mission 2 implementation first, followed later by distinct real-migration authorization.
2. Approved maintenance window affecting original and authenticated backend writes, all affected users notified through the user's own chosen process, timers explicitly resolved by the user, services drained and exclusive administrator access assured. No messaging is authorized here.
3. Fresh complete backups/restore verification, reviewed recovery configuration availability and secure off-host recovery protection decision. Current local artifacts alone do not protect against disk/volume loss.
4. Fresh empty destination, identity/membership/provider/creator checks, full schema/index/collision/progress baselines and explicit local confirmation of immutable IDs plus newly generated plan digest.
5. Approved exact write allowlist, transaction/receipt protocol and compensation plan; targeted rehearsal evidence and a separately approved final authenticated UI plan.

If direct database writers cannot be excluded, missing recovery prerequisites or an active timer remain, destination research appears, or the bound identity changes, stop before cutover and report the blocker. No automatic merge, identity guessing or real-data repair is allowed. Future necessary index/architecture transitions require separate review; none is needed for the current observed dataset.

## Checks and open status

Mission 1's eight requirements PASS at their actual scope (inventory, recovery or design/specification); see [acceptance matrix](00-executive-summary.md#mission-1-acceptance). Migration implementation/execution, fault-injection and compensation tests, off-host recovery copy, maintenance authorization, fresh Mission 3 destination confirmation and migrated UI checks are **PENDING**, not failed or passed tests. No regression/build/provider suites were rerun for documentation; retained Stage E acceptance remains prior evidence, not fresh Mission 1 results.

Review the design and recovery prerequisites before authorizing Mission 2. No next mission starts automatically.
