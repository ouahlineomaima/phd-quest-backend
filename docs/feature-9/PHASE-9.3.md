# Phase 9.3 — Roadmap deadlines, reminders and final presentation

Owner fully accepted Phase 9.3, including the final visual corrections. Prior
accepted evidence is reused. See RELEASE.md for approved publication scope;
production access, real email, merging and deployment remain unauthorized.

## Data and guarded commands

- Optional level `targetDate: YYYY-MM-DD | null`, with server-controlled
  `targetDateChangedAt`. Existing `add-level` / `edit-level` commands accept the
  date. Omission preserves the date on edits; null clears it. Completed/current/
  locked levels retain existing metadata-edit eligibility. Dates never change
  completion, revalidation, XP, streaks, numbering or checkpoint eligibility.
- Optional `defenseTargetDate` and server-controlled `defenseTargetChangedAt` live
  in existing roadmap state. `set-defense-target {targetDate}` uses the existing
  `/api/roadmap/commands` revision, ownership and transactional guards. Defense is
  permanent metadata, never a level/year, completion state, checkpoint or reward.
- `/api/roadmap/structure` adds `defenseTargetDate`; level responses include optional
  target dates. Invalid dates reject with 400; stale revisions retain the existing
  409 behavior. No blind retries or new confirmations for ordinary date edits.
- Dates are calendar dates, not UTC instants. Display uses shared date formatting;
  overdue means a target date before the research calendar's current day on an
  incomplete level. The amber clock supplements, rather than replaces, status.

V2 roadmap JSON optionally accepts `defenseTargetDate` at the top and `targetDate`
on levels. The existing V1 DTO/normalization remains unchanged. Exports omit unset
dates. An import omitting Defense target metadata preserves the existing permanent
target; an explicit date/null changes/clears it. Replacement levels follow existing
replacement semantics. No historical progress/ID policy changes.

## Reminders

Two independent kinds extend the existing preferences, bounded discovery, leases,
quiet-hour catch-up, channel intersection, delivery rechecks and durable receipts:

| Kind      | Default leads                            | Route                    |
| --------- | ---------------------------------------- | ------------------------ |
| `levels`  | 10080 / 1440 minutes (7 days / 24 hours) | Roadmap, stable level ID |
| `defense` | 43200 / 10080 minutes (30 days / 7 days) | Roadmap                  |

Both default enabled with in-app delivery; Desktop/email remain opt-in and Web Push
remains disabled. Up to three distinct leads, bounded to 30 days for these two kinds;
existing kinds retain their seven-day maximum. Legacy six-kind preferences normalize
with safe new defaults without a backfill, losing saved settings or opting into new
external channels. Disabled global/category/channel controls remain authoritative.

Date-only event anchors use local midnight in configured reminder timezone and expire
at the end of that target day. Lead minutes retain existing relative-time semantics.
Discovery still visits at most five workspaces and twenty sources per kind per scan;
it schedules within the existing seven-day work horizon. The Defense 30-day lead is
discovered when its due time enters that horizon. Existing workspace indexes bound
the maximum 201-level scan; no new index or polling service is introduced.

Date changes/removal and guarded completion obsolete pending/processing jobs in the
same transaction. Delivery also rechecks actual source dates, historical completion
and preferences, including already queued external work. Delivered records are kept.
Semantic IDs include source/date/lead; changing preferences or dates does not replay
delivered occurrences. New/changed dates do not backfill leads that already elapsed.
Existing quiet-hour/restart catch-up retains only the most recent eligible due lead.
Already-sent external messages cannot be recalled; existing ambiguity/budget controls
are unchanged. SSE and Web Push remain disabled; no real provider requests were made.

## Appearance and artwork

Map appearance moved to the main Roadmap toolbar beside Manage roadmap. Persistent
options are Fantasy Game, Anime Adventure and Normal, independent of theme. Existing
preferences retain their selection/default. Normal reuses flat card/node styling,
the same ordered data, details, validation and management commands, plus equivalent
Defense date/remaining-time information. Preference changes have no research effects.

Two targeted built-in asset generations use the approved board: icy/snowy foundation
for Fantasy and green/purple rock foundation for Anime, both with prominent caps,
secondary flags and blank signs carrying live accessible text. Existing islands,
backgrounds, banners and markers remain intact. Local alpha WebP derivatives and
fingerprints/prompts are documented in frontend ARTWORK.md. Serpentine positioning
and mirrored sign/trail anchors are preserved. Dates appear below the Defense sign;
hover/focus reveals remaining calendar days. There is no automatic Defense completion.

## Compatibility and deployment

Backend first, then frontend. Optional Mongoose metadata and additive notification
validator enums need the existing startup initializer's `collMod` permission. No new
collection, environment variable, destructive backfill or manual migration is needed.
No data was migrated outside disposable synthetic tests. Existing preference data,
notification history and research backup formats remain backward-readable by this
reader. New dated V2 files/backups require the updated reader; older strict readers
may reject them. Prefer a compatible forward fix after new dates/jobs are written.

Research backups retain dates/history. Explicit restoration resets date scheduling
anchors to restore time to prevent old reminder replay while preserving research
timestamps, validation and completion. Preferences remain outside research-only
backup/template scope, consistent with the existing application.

## Verification and documentation

Targeted backend coverage: date validation/leap day; legacy preference normalization
and 30-day boundaries; guarded date edits/removal, ownership/stale revisions; delivery
deduplication, date changes without replay; completion suppression; actual V2 import
and research backup restoration. Existing reminder timezone/DST/channel unit evidence
is reused alongside the affected checks. Synthetic clock/Date assertions and a browser
route-readiness wait were corrected; authentication/security controls were unchanged.

Focused browser coverage: real synthetic level/Defense date editing, removal/reload,
overdue clock retaining current status, three persisted appearances, both themes,
mobile overflow, remaining-time keyboard tooltip and unchanged level/history states.
Evidence/screenshots: `.artifacts/feature-9-3/`. Builds, declarations and scoped quality
results are recorded in the final local implementation report. No full suite repeated.

Help & Guide and Design System document date editing, supplemental status, toolbar
appearance, Normal mode and configurable deadline reminders. Checkpoint deadlines and
weekly-review completion reminders remain unsupported; no Phase 9.4 cleanup included.

## Owner acceptance

### Final visual correction evidence

Normal restores the historical progression template from frontend commit `27eeae1`
(Camp row, year cards, connected/staggered nodes and original status styling),
adapted only for current guarded details, dates and permanent Defense metadata.
Obsolete management controls/business logic were not restored. The toolbar says
Roadmap view; Defense date editing uses a ghost Clear action, Cancel then Save changes,
and 24px spacing before Camp.

The focused frontend correction browser pass passed (128 requests, zero page errors):
historical layout/status structure, current details interaction, overdue indication,
clear/save/cancel, both themes/mobile and unchanged research state. Evidence lives in
`.artifacts/feature-9-3/visual-corrections/`. Frontend build and scoped quality passed.
Accepted backend/reminder checks were reused, not rerun. No backend application,
artwork, provider or production changes were made for this correction.

1. Change/clear a level date in Manage roadmap, reload, and inspect details/tooltip.
2. Check an overdue incomplete level keeps its progression color with an amber clock.
3. Set/clear Defense target; inspect its date and remaining time in all three modes.
4. Switch appearance beside Manage roadmap; reload and check light/dark/mobile.
5. Inspect Level / PhD Defense reminder defaults and independent timing/channel controls
   in Settings. Use only synthetic activity for delivery acceptance; no real email.
