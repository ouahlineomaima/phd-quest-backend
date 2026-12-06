# Workspace backup and recovery — current contract

Sign in to the intended workspace and open **Settings → Backup & recovery**. Export and
retain the downloaded JSON privately. Restore is an explicit replacement of that workspace's
research, never a routine health check, account recovery or production rollback shortcut.
Do not start another research writer or change infrastructure to access the backup screen.

## Files and endpoints

The updated reader supports `schemaVersion: 1` and `2`, with `application: "phd-quest"`,
`exportedAt` (UTC), `settings: {timezone, weeklyBaselineMinutes: 360}`, exact section counts
and research `data` arrays. Exports use V2 when flexible `roadmapState` exists and V1 otherwise.
The common sections are weeklyPlans, xpTransactions, dailyActivity, roadmapLevels, goals and
achievements. Current exports also contain focusSessions, supervisors, supervisorMeetings,
skillCategories, researchSkills and skillTreeState; supported older files may omit optional
sections. V2 requires exactly one valid roadmapState document. Maximum file size is 20 MiB.

Account credentials, sign-in identities/sessions/tokens, operational guards, hosting secrets
and infrastructure are not a research export. Theme preference remains on the device. The
destination calendar timezone must match; restore does not change environment configuration.

- `GET /api/backup/export`: authorized consistent snapshot/JSON attachment; never reports an
  incomplete export as success.
- `POST /api/backup/preview` with `{backup}`: strict schemas, cross-record/history/topology
  validation, counts, digest and destination revision; no replacement.
- `POST /api/backup/import` with `{backup, digest, revision, confirmation: "REPLACE ALL DATA"}`:
  fresh validation and transaction-time authorization/revision checks, then atomic scoped
  replacement. Use the current preview, not a stored proof from an earlier state.

Keep a fresh export of the current workspace before any replacement. Review the preview's
version, timezone, counts and disclosed legacy conversions, type the exact confirmation and
inspect the restored dashboard after success. Stale/duplicate confirmations conflict; inspect
current state and explicitly preview again. An interrupted/uncertain response may follow a
commit, so never blindly retry or force compensation.

## Relationships, history and timers

Strict validation checks ledger/activity/achievement consistency, task identities, goal
periods/associations, topology, checkpoint generations, skills, meetings and timer receipts.
Unknown, duplicate, dangling or inconsistent records are rejected. User-defined descriptions,
historical unlock dates, measured/effective/applied durations and application markers remain
preserved; restore does not replay rewards, completion or time application.

Restoration regenerates root identities, year/checkpoint generations and edit versions while
remapping qualified internal references together. Stable task references remain `weekId:taskId`.
Identity-less historical checkpoint links stay unverified; current titles/numbers never guess
their old meaning. Other workspaces and authentication data are not replaced.

Old V1 objective/history files remain supported through the existing deterministic unified
goal conversion and stable source mappings, without replaying XP/activity. Explicit restore
of a recognized old twelve-level map discloses and adds uncompleted Preparation Camp while
preserving saved research; later progression waits for manual Camp completion. Historical
achievements do not imply validation of a replacement map.

Optional break metadata is validated in either envelope version. Explicit restore freezes
elapsed time at export, restores unfinished Focus and breaks **paused**, clears old owners
and rotates edit versions. Already expired new breaks restore completed. Storage time is
never research time. A user-global active timer in another workspace blocks an incompatible
restore. Exactly-once application receipts are retained, not applied again.

## Reader and rollback limits

New V2 topology and break metadata require the updated reader. A V1 envelope does not make
new break metadata readable by a pre-3.13 backend. Never strip fields, downgrade the version
or use a preceding release to force restore. Workspace restoration intentionally remaps
identities and is not physical point-in-time or full account/database recovery.

See [Feature 3.13 upgrade/rollback](feature-3.13/UPGRADE.md) and
[production operations](deployment/OPERATIONS.md) for fresh encrypted full-account recovery,
ownership/index verification and separate approval requirements. Keep local databases, the
MongoDB volume, historical artifacts and separate recovery keys. Never remove volumes or
replay research transfer as a recovery step. Local-only recovery remains an accepted limitation;
no off-host verification or automatic scheduled full-account backup is claimed.

Focused V1/V2, relationship and paused-break restoration evidence is in
[flexible roadmap](feature-3.13/FLEXIBLE-ROADMAP.md) and [Focus breaks](feature-3.13/FOCUS-09B.md).
Use existing owned auth-test harnesses for verification, never personal/production databases.
