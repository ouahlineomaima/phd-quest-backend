# Review 09B — embedded break lifecycle

An optional strict `break` object in the Focus record contains its UUID, target policy, 300/900-second target, state, timing anchors, fractional accumulated milliseconds and optional notification-claim timestamp. New standalone breaks carry `breakPolicy: "target"`; existing unmarked breaks remain manual. The parent Focus keeps its identity/task/target and existing user-wide active slot. No new collection, index migration or Focus state.

## Commands

Existing authentication, origin/CSRF, workspace permission, transactional write guards and version checks apply. New routes under `/api/focus-sessions`:

- `POST :id/breaks` with `{breakId, targetSeconds}` and If-Match: accumulate running Focus precisely, pause it and start one embedded break. Repeated latest-ID creation is idempotent; different settings conflict.
- `POST :id/breaks/:breakId/pause|resume|end|reconcile`: require the current break identity and If-Match. Reconcile only finalizes a server-expired interval. Terminal end/reconcile commands are idempotent reads; stale IDs cannot affect replacements.
- `POST :id/breaks/:breakId/notice`: atomically claims a completed embedded or new standalone break notification and returns `{session, announce}`. Duplicate claims return false; first claim requires If-Match. This is best-effort notification delivery, not a second timer lifecycle.

Focus resume/stop/discard is blocked while an embedded break is active. A naturally expired break is finalized at its exact persisted deadline. Reads only project expiry; guarded commands persist it. Focus always remains paused after a break, reserving its active slot until explicit resume/stop/discard. Paused intervals and break time never change measured Focus, research history/statistics, task time, XP or streak rules. Existing corrections and exactly-once application are retained.

## Compatibility and restoration

Strict backup validation accepts optional metadata in both supported V1/V2 files and rejects unknown/inconsistent fields, states, durations and timing anchors. Export retains persisted anchors; explicit restore freezes elapsed time at export, pauses unfinished Focus/breaks, rotates edit versions and retains the existing cross-workspace active-slot guard. Already expired new breaks restore completed. No offline storage interval is counted.

Old V1/V2 files without these fields remain restorable. New metadata requires the updated reader; older application versions must not strip it or be used to restore these backups. No destructive backfill, real-data migration or production change.

## Verification

`test/focus/timer-breaks.integration.cjs` uses only harness-owned UUID databases. Eight sequential integration subtests cover real transactional persistence, fractional accumulation, clock-derived expiry, app restart, concurrent commands/claims, stale identities, user-global active exclusion, immutable Focus time/statistics, exactly-once task application, strict backup validation and new/old restoration. Together with ten retained manual-clock checks, 19 results pass (including the integration parent). Frontend lifecycle/browser evidence is described in its `docs/feature-3.13/REVIEW-09B.md`.

The local UX demo backend serves the new code at port 3000; personal/production data and recovery artifacts are untouched. Manual acceptance is pending. No push or deployment.

Authenticated backend and frontend production builds, configured lint and changed-file formatting pass. Verification is limited to the affected timer/backup behavior and retained timer regressions.
