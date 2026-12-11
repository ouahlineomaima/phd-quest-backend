# Feature 4.1 Phase B1 — hotfix integration into main

Final status: B4 verification and B5 manual acceptance are approved; see [CLOSURE.md](CLOSURE.md). The preparation/uncommitted/unverified statements below are historical stage records.

B4 update: essential consolidated verification passed; see [PHASE-B4.md](PHASE-B4.md). Source remains uncommitted and production unchanged. Preparation-only verification statements below are retained as historical stage evidence.

Status: source integration prepared, conflicts resolved, **uncommitted and unverified**. No final integration commit, push, PR or deployment is authorized. Phase B2/B3, SSE and additional synchronization optimizations are excluded.

Follow-up: B1 source integration has been user approved. Separately authorized B2/B3 implementation is now documented in [PHASE-B2-B3.md](PHASE-B2-B3.md); the sections below retain the B1-only record. Combined verification and commit approval remain pending.

## Acceptance and ancestry

- Phase A is deployed and user accepted: 25/25 local checks and 13/13 production checks, no outstanding blockers. C3 is resolved.
- Backend approved hotfix: `e7afa9bd936c17d870e0d3d49892d5b457d235da`; fetched production: `f13bc71b1829e51edc0e7205b0cc5f1b7f563d31` (merge of that exact commit).
- Frontend approved hotfix: `cb37eb74440c1c09a45bd749d08a708f599adae0`; fetched production: `236cfbfdb6c9ce9e1cc4458a310c936b3278a182` (merge of that exact commit).
- Main commit references remain backend `d3868efc8c00f896c64ad98725795ff394247923` and frontend `f34f77625d8c3aabc86ac5d2f728ed36277fcb6c`. Feature 4 and all other unreleased main commits are retained. Hotfix branches are retained.

## Integration and review

Used `git cherry-pick --no-commit` for each approved commit on its existing main. Conflict resolution retains both sides' behavior rather than replacing main with the production tree. The cherry-pick operation is quit without continuation/commit after resolution, and changes are left unstaged for review.

Backend conflict: `quality-scope.json`; retained UX-demo/roadmap entries and added the hotfix launcher/test/documentation scopes. Automatic merges preserve main's account/profile repository and controller capabilities and existing environment validation while adding the accepted rate policies, group counters and endpoint metadata. Sensitive authentication, trusted IP, CSRF, ownership and workspace safeguards remain intact in the reviewed diff.

Frontend conflicts and resolutions are detailed in its companion B1 note: quality-scope union; auth error enforcement plus scoped cooldown reporting; persistent Focus breaks plus hotfix synchronization; current searchable Help & Guide plus recovery instructions. Main's account editors, initialization routing exceptions, research error behavior and all Feature 4 social source are retained.

Affected backend files are the approved hotfix set: auth settings/guard/controller/rate service/repository/model/interface; exception headers; workspace/initialization and backup/import controller metadata; focused tests and isolated launcher; quality tooling and these documents. No dependency, hosting configuration, research schema, social source or migration changes were added.

## Verification boundary and remaining concerns

Only Git ancestry, source/diff inspection and documentation work were performed. No tests, builds, lint, format checks, browser scenarios, database commands or production requests were run. Existing Phase A evidence remains valid for Phase A; it does **not** mark the combined main implementation verified.

Pending separate verification: main's full environment validation and authenticated startup, grouped rates on Feature 4 routes, account updates and private-state isolation, persistent Focus/break reconciliation with shared cooldowns, exactly-once time application, and cross-feature fixtures. Existing social polling, notifications, friends, competitions and victory retrieval have not been redesigned or converted to new transports. Their B2/B3 follow-up remains separate; this B1 step does not claim Feature 4 production readiness.

Accepted deferred observation: **Focus current-state requests occur on repeated tab returns. Additional optimization is deferred until after Feature 4 publication.** Existing return-triggered Focus refresh and hotfix CSRF freshness remain unchanged.

## Environment and documentation preservation

Before switching branches, stopped only the known Angular source watcher on4301, preventing automatic recompilation and accidental mixed-version acceptance. Left the already compiled isolated backend on3101 running; it still represents Phase A, not the unverified integrated main. Existing 4200/3000 writers remain stopped. No server rebuild, restart, configuration replacement or database access occurred.

All synthetic acceptance fixtures, UX/social environment files, personal/local databases, production configuration, provider secrets and recovery artifacts are retained. The Phase A launcher deliberately requires its hotfix branch; do not rerun setup or point the old compiled runtime at a different database to evaluate main. A matching isolated main runtime can be started during separately authorized verification.

Help & Guide impact: the approved recovery guidance is integrated into main's existing searchable Troubleshooting section without discarding its current resource/social, roadmap, backup, break or AI Agent Toolkit instructions. No new user-facing behavior is advertised.

Next: review this uncommitted integration, authorize targeted verification in a matching isolated runtime, resolve any resulting integration defects within scope, then request explicit final commit approval. Do not commit/publish/deploy or implement B2/B3 automatically.
