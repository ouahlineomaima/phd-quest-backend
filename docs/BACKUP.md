# Backup and recovery

Start locally from the workspace root:

```powershell
docker compose -f phd-quest-backend/infra/docker-compose.yml up -d --wait
```

Open http://localhost:4200/settings. Choose **Export backup** and retain the downloaded JSON. To recover, select **Restore backup**, choose that file, review its date/version/counts, type `REPLACE ALL DATA`, then apply. Open the restored dashboard after success. Export the current workspace first if you need to retain it. Container restarts preserve the external MongoDB volume; never remove that volume as part of recovery.

The version-1 JSON contract contains `application: "phd-quest"`, `schemaVersion: 1`, `exportedAt` (ISO UTC), `settings: {timezone, weeklyBaselineMinutes: 360}`, exact record `counts`, and `data` arrays named `weeklyPlans`, `xpTransactions`, `dailyActivity`, `roadmapLevels`, `goals`, `achievements`, plus optional `focusSessions`. Root records use stable lowercase ObjectId strings in `id`; nested task/checkpoint/event identifiers are preserved. MongoDB `_id`/`__v`, operational write guards, credentials and infrastructure are excluded. No application settings collection exists; the calendar timezone is included to interpret history. Browser theme preference remains on the device. Maximum file size: 20 MiB.

Endpoints:

- `GET /api/backup/export`: consistent snapshot, JSON attachment; never returns an incomplete export as success.
- `POST /api/backup/preview`: `{backup}`. Validates every section with application schemas and cross-record history rules; returns metadata, counts, SHA-256 `digest` and destination `revision`. Does not replace data.
- `POST /api/backup/import`: `{backup, digest, revision, confirmation: "REPLACE ALL DATA"}`. Revalidates the full file and requires a writable replica set. All six sections are replaced in one majority-committed transaction. Every application writer shares a transactional guard; a changed destination revision rejects the preview with 409. Repeated submissions with the old revision also reject safely. Re-preview and explicitly confirm again when appropriate.

Restore supports replacement only. It preserves immutable reward sources, historical completion/activity, fixed research progression and supported achievement definitions/unlocks. Unknown fields/versions, missing sections, invalid timestamps/counts/references and impossible progress are rejected before deletion. The backup timezone must match the configured application timezone; restore never edits environment/configuration files. On a fresh installation, configure the same calendar timezone before recovery. There is no automatic startup restore.

A validation error leaves data unchanged. A transaction failure rolls back all replacement writes. If the connection is interrupted after submission, reload and inspect the workspace before retrying: the server may already have committed. Production checks: `npm run build`; focused Mongo verification: `node test/backup/restore.check.cjs` with MONGODB_URI set. The check creates and removes only its own random validation databases; never run a destructive recovery check against user data.

Preparation Camp compatibility: schemaVersion 1 accepts either the legacy twelve research chapters (1-12) or all thirteen roadmap levels (0-12). Level 0 has `year: null` and manual completion before later chapter progression. Restore of a legacy backup adds an uncompleted camp and preserves all recorded work; an active research chapter is locked until camp completion resumes progression. New backups include camp checkpoints, evidence and goal links. Goal references to level 0 require that level to be present in the backup. Preparation does not contribute to research chapter achievement evidence; the journey completion count includes all thirteen chapters.

Focus history: new version-1 backups include optional `focusSessions` data and its matching count. Older backups without both restore with empty focus history. Applied focus totals are derived from saved application markers, never replayed into manual actualMinutes during restoration. Unapplied historical tasks may be unavailable; applied sessions must reference a restored task. See [focus policies](FOCUS.md). Browser-local unsaved timers and breaks are not backed up.

Feature 3.9 adds optional per-week capacity/phase/theme, objective metadata and stable objective-goal links, task objective references and retired task identities. They remain in schemaVersion 1 exports. Old backups need no new fields; empty manual weeks and historical overloads are accepted. New metadata rejects dangling objective/goal links, duplicate identities and inconsistent validation history. Restore rotates weekly planning editor tokens; capacity validation for new allocations does not rewrite historic records during restore.

## Unified goals and migration recovery

Feature 3.9.1 retains schemaVersion 1. Optional goal scope, week/month, deliverable, migration provenance and native-validation history are exported with existing records. Weekly plans preserve deterministic objective-to-goal mappings and their legacy source history. Restore validates the original backup, converts legacy objectives using the same deterministic migration, then validates the complete resulting dataset before replacing anything. Preview discloses the goal migration report and resulting counts. Missing legacy scope means unrestricted Research; title/date inference is never used. Dangling or ambiguous references stop restoration.

Before applying the explicit live migration, export and validate a backup, retain its SHA-256 digest, inspect the migration inventory, and successfully restore that file into an owned disposable database. Confirm only a fresh conflict-free migration preview. The intended research writes are limited to goals and weekly_plans; the operational write revision also advances. Preserve all original source fields and compare unrelated collection fingerprints, XP, activity and achievements afterward. A second preview must propose no additional goals or plan writes.

For recovery on this release, preview and restore the saved version-1 backup through Settings; its original objectives are deterministically converted again, preserving history and stable goal identities. This is a full-workspace replacement and must be explicitly reviewed, never a routine test on real data. To revert the application architecture itself, use the saved backup with the preceding release in an isolated checkout first, verify recovery there, and plan a deliberate rollback. Never delete MongoDB volumes or rewrite XP history. Local pre-migration backups and verification artifacts are ignored and must not be committed.

# Flexible roadmap compatibility (Review 05B.2)

Current flexible workspaces export schemaVersion 2 with one additional `roadmapState` record containing ordered year identities and the immutable legacy-alias counter. V1 backups remain readable and are converted only during explicit restore. Root, year and checkpoint identities and their related references are remapped together; unqualified historical checkpoint links remain unverified. See [the current roadmap model and recovery procedure](feature-3.13/FLEXIBLE-ROADMAP.md). The version-1 notes below describe retained legacy compatibility.
