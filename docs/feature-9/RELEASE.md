# Feature 9 — Accepted release candidate

Owner acceptance is complete for Phases 9.1, 9.2 and 9.3, including the final
historical Normal layout, Defense form spacing and Roadmap view terminology.
Publication to main and main-to-production PR preparation is authorized. Only the
owner may authorize merging/deployment separately. Phase 9.4 is not part of this release.

## Included behavior

- Dedicated roadmap management, stable year/level/checkpoint identities, protected
  structural ordering/moves and bidirectional goal/checkpoint editing.
- Optional descriptions, independent evidence notes and compact explicit checkpoint,
  level completion and revalidation confirmations using the existing guarded commands.
- Illustrated, responsive serpentine progression; four reusable year styles,
  permanent decorative Defense destination and three persisted Roadmap views.
- Optional level due dates and Defense target, independent overdue indicators,
  configurable Level/Defense reminders using existing durable notification delivery.

Completed/current topology, historical completion, revalidation, task/goal history,
XP, achievements, authorization and transactional revision checks remain authoritative.
Dates, views and artwork do not advance research. Web Push and SSE remain disabled.

## Accepted verification

Reuse the phase documents and existing isolated synthetic evidence. The owner
accepted the full feature and final corrections. The 9.1 correction evidence includes
six browser scenario groups; 9.2 includes four layout unit cases and scoped preference
integration. Phase 9.3 has 12 targeted backend test results and an initial focused
browser pass across three views/themes/mobile. Its final visual correction pass
passed with 128 requests and zero page errors, checking original template structure,
current details interactions, date forms, responsive spacing and research preservation.
Both application builds, backend declarations and scoped lint/format passed.

Release review found one test-only CI mismatch: the new deadline unit case referenced
the auth-test output instead of CI's standard `dist` output. Only those two import
paths were corrected; the affected one-result test passed against `dist`. No application
behavior changed and no accepted suite was repeated. GitHub checks are reported with
the PRs after publication; no local full-suite or production test is claimed.

Help & Guide impact: instructions for management, checkpoint evidence/confirmations,
year styles, Roadmap views, date editing and independent reminders are updated.
Design System, AI roadmap prompt and artwork manifests/prompts are included.
Private screenshots, original generation sources, logs/configuration, credentials,
synthetic database contents and historical Feature 6 experiments are excluded.
Required optimized production WebP/SVG artwork is included, with 25 verified
historical/current asset fingerprints. No external asset service/dependency is added.

## Git baselines

Fetched production merge revisions at preparation (not live deployment inspection):

- Backend: `369626703125140b9e6832c434aa1adeaf7da8fd` (Feature 8 PR #9).
- Frontend: `109a1c4872866094b2d05632be30c223d8ce4714` (Feature 8 PR #11).

Their trees matched previous main tips. Main was fast-forwarded to these merge
commits without changing application source; all deployed Feature 6–8 work is retained.
Experimental branches and private recovery artifacts remain local/unchanged.

## Owner deployment sequence

1. Before merging/deploying, retain a fresh owner-managed full operational backup
   and its recovery material. Include research, authentication, preferences, notification
   reminders/outbox/history and control data. A research-only application export or
   roadmap template does not cover all of those. Retain the matching old artifacts
   and actual currently deployed revisions; the Git baselines above are not proof
   of what a hosting service is running. This task did not access/prepare production backups.
2. Review both PRs and green CI. Merge/deploy **backend first**, preserving the existing
   application origin, replica-set transactions, credentials, limits, offsets and
   disabled deferred transports. No new environment variables are required.
3. The existing research persistence initializer must successfully update strict
   validators for notification preferences/reminder kinds via `collMod` and retain
   its existing list/createCollection/createIndex permissions. Existing indexes are
   reused. No new collection/index, destructive backfill or separate migration command
   is required. If validator initialization fails, stop before frontend publication;
   fix narrowly scoped permissions rather than weakening validation.
4. Confirm backend startup/health and matching revision, then merge/deploy frontend.
   Keep any old backend instances from continuing to serve writes with obsolete
   validators/serializers during release. Do not run mixed old/new workers after cutover.
5. Run the minimal non-destructive smoke checks below. Research mutations and delivery
   scenarios remain covered by synthetic local acceptance, not the live workspace.

## Compatibility and rollback

- Optional year style, level target/changed-at and Defense target/changed-at metadata
  are additive. Old roadmaps and v1/v2 imports still read; absent styles derive stable
  defaults without write-on-read. Empty descriptions remain valid. Historical objectives,
  aliases, checkpoint/goal links and backup envelopes are retained.
- V2 template export includes styles and set dates but not research progress. The
  updated backup reader preserves metadata/history and recalculates date scheduling
  anchors on explicit restore, preventing historical reminder replay. Appearance is a
  user/workspace preference and stays outside research-only backups/templates.
- Legacy six-category reminder preferences normalize safely; new Level/Defense defaults
  are enabled in-app with external channels off. Existing opt-ins, quiet hours/timezone,
  global switches, budgets and relevance checks still apply. Date edits/removal and level
  completion obsolete pending jobs; delivered history remains. Already sent delivery
  cannot be recalled, and elapsed lead times are not backfilled.
- **Backend downgrade after new metadata/preferences/jobs have been written is unsafe.**
  Older strict readers/validators can reject dated/style exports, new preference fields
  or reminder kinds, or drop unknown metadata during writes. Restoring old validators
  alone does not make those records compatible. Prefer a forward fix.
- Frontend rollback may retain the new compatible backend; older clients must not be
  allowed to overwrite newer fields unintentionally. A full backend rollback requires
  stopping writers and an owner-approved compatibility assessment/recovery plan with
  matching data, validators, preferences and delivery control state. Restoring a whole
  backup can lose subsequent research and replay delivery/accounting operations; never
  blindly restore or strip metadata. No automatic downgrade or destructive cleanup.

## Minimal post-deployment smoke checklist (owner only)

- Health/version and startup validators succeed; existing sign-in/workspace still opens.
- Roadmap shows existing year/level order, current/completed states and details unchanged.
- Inspect all three views, both themes and mobile; verify persisted view on reload.
- Open Manage roadmap read-only and inspect descriptions, checkpoint links/evidence,
  level dates and Defense target. Cancel any editor without saving.
- Inspect independent Level/Defense reminder defaults and existing delivery preferences;
  confirm Web Push/SSE remain off and no unexpected delivery errors. Do not trigger
  synthetic activity or send a live email merely to repeat accepted tests.

## Limitations and release gate

No functional blocker is known from accepted evidence. Backend-first deployment,
fresh recovery coverage, required validator permissions and green PR CI are owner
release prerequisites. Reminder discovery remains bounded by the existing scheduler
and hosting availability; checkpoint deadlines and weekly-review completion reminders
remain unsupported. Final PR/CI results are recorded in the publication report.

No production reads/writes, real email, PR merge or deployment were performed here.
