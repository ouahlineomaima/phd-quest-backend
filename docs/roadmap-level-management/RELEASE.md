# Enhanced Roadmap Level Management release

25 December 2026. Independent release; Feature 6 is paused at Phase 6.1.B. The owner approved all six final UX checks without feedback and accepted prior functional/automated evidence. Publication of main and production PR preparation are authorized. PR merge, deployment, configuration changes and production data access are not authorized by this release-preparation step.

## Scope and accepted evidence

- Ordered expected-outcome editing; checkpoint creation, editing, deletion and ordering; direct compact card actions and drag handles with keyboard/touch alternatives.
- Atomic structural drafts, cancellation, revision checks and one signed-preview deletion confirmation. Validated deletion requires explicit invalidation; goals/tasks survive removal of checkpoint associations. Existing external-reference blockers remain.
- Completed levels retain historical completion dates and journey position. Required validation changes set a separate sticky Needs revalidation condition; explicit revalidation grants no rewards or progression. Preparation Camp remains Level 0 and unlocks Level 1.
- Optional persisted validation/history fields and compatible V1/V2 backup readers; existing records do not acquire a revalidation requirement merely by deployment.

Accepted evidence: 11 existing flexible-roadmap scenarios, 8 new integration scenarios, 5 initial browser groups and 7 focused direct-action browser checks passed. Backend/frontend builds, affected lint and formatting passed. The six final UX checks are PASS, user validated. Publication reuses this evidence; no new local build or test campaign is required. GitHub Safe verification results are reported on the release PRs; publication is not evidence of CI success.

Help & Guide impact: roadmap editing, validation, deletion, AI roadmap instructions and backup downgrade guidance were updated in the frontend, together with the Design System. No new import JSON contract, infrastructure, dependency or auth/rate-policy change is included.

## Integration and exclusions

Fetched production baselines: backend `b3d7f4adae5376f7f5ad261398be33086a418b9a` and frontend `3bba90e7aa3b85e045242015b6706de3d612a43b`. Each was one already-deployed merge commit ahead of main with an identical file tree. Main was fast-forwarded through these existing merge commits before the enhancement commit; accepted history is preserved without rewriting it.

Only roadmap/backup compatibility source, frontend UX, associated tests and this documentation belong to the release. Feature 6 documents, feasibility code and experiment branch references stay untouched and outside the release commits. Private acceptance guides, recovery copies/keys, synthetic database exports, screenshots, logs, dependencies and build output remain ignored and are not published. Tests contain only synthetic test definitions and use existing owned-database guards; no fixture database or credentials are added.

## Deployment order — separate approval required

1. Preserve existing recovery artifacts. Before deployment, obtain a fresh backup using approved tooling and verify its coverage. Existing limited research-backup/local-only recovery exceptions remain limitations, not proof of full operational or off-host recovery. No production backup or database access was performed during this preparation.
2. Merge/deploy the **backend production PR first**, using existing Render configuration and production database identity. No migration, index change, destructive backfill, seeding, database rename or environment change is required.
3. Confirm the deployed backend revision is healthy and supports historical revalidation and the atomic checkpoint command. Read an existing roadmap and confirm its current position/history are unchanged; no automatic revalidation should appear on untouched historical levels.
4. Only after backend readiness, merge/deploy the **frontend production PR** using the existing Cloudflare configuration. The new frontend requires the new backend commands.
5. Perform a concise owner smoke check: direct checkpoint actions, Save/Cancel, disabled validated deletion, ordering, and separate revalidation status. Use designated synthetic data for writes; preserve real research, accounts, XP and achievements.

## Rollback restrictions

Before new-format data is written, a reviewed coordinated rollback may remain possible. Once optional revalidation/history metadata has been persisted or exported, older backend/backup validators may reject it or prohibit the accepted historical edits. A frontend rollback alone does not undo those writes. Prefer a compatible forward fix. Do not remove metadata, replay initialization/migrations or restore an old database over subsequent research to force a downgrade. Any recovery requiring writer suspension/restoration needs its own approval and current integrity evidence.

Remaining operational gates: green PR CI and separate owner approval to merge/deploy backend, then frontend. Existing accepted backup limitations remain. No additional functional blocker was identified in the accepted verification.
