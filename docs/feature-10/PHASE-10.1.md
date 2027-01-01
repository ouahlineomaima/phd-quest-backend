# Feature 10.1 — Personal Challenge Management

Final status (2027-01-01): owner accepted this phase as part of Feature 10. Historical pending/uncommitted notes below describe implementation-time status; see RELEASE.md for current publication authorization and deferred D29-D32.

Local implementation, owner acceptance pending. No publication, production access,
real email, reward issuance/consumption, competition reward or Achievements redesign.

## Contract and policy

`/api/challenges` uses existing authenticated workspace guards, CSRF for commands,
PLAN_UPDATE plus existing progress/task/Focus/goal/roadmap read permissions. Ownership
is user + trusted workspace; no client owner identifiers are accepted. Safe responses
omit owner IDs, request keys and internal timing/evidence storage fields.

- `GET /policy`: version, thresholds, six customizable templates, timezone/limits,
  `rewardsIssued:false`.
- `GET ?tab=active|history&page=1&pageSize=10`: database-paginated rows and metadata;
  active includes upcoming. Page sizes 5/10/20/50; invalid pages clamp after mutations.
- `POST /`: title, optional description/personalReward, metric, target, startDate,
  mandatory deadline and UUID requestId. Creates once using a scoped unique key.
- `PATCH /:id`: fields above except requestId, with current If-Match editVersion.
- `POST /:id/cancel`, `POST /:id/complete`: If-Match. Only active manual challenges
  can complete explicitly. Completed/cancelled/expired history is immutable.
- `POST /synchronize`: authenticated, scoped bounded catch-up. Used on entering the
  Challenges page, without a timer/poller or blind network retries. GETs do not mutate.

Policy `personal-challenges-v1` is centralized server-side. Thresholds are:

| Metric      | Bronze | Silver | Gold | Unit                         |
| ----------- | ------ | ------ | ---- | ---------------------------- |
| tasks       | 20     | 50     | 100  | distinct first completions   |
| focus       | 10     | 25     | 50   | measured hours               |
| xp          | 200    | 500    | 1000 | recorded positive earnings   |
| days        | 14     | 30     | 60   | consecutive qualifying dates |
| goals       | 5      | 12     | 25   | first validations            |
| checkpoints | 3      | 6      | 12   | first validations            |

Personal is below Bronze with no functional reward. Bronze/Silver/Gold snapshot
1/2/3 **prospective** Freezes; manual always has zero. No balance, claim or issuance
exists. Metric/target/dates lock at activation for eligible challenges. Metadata
edits preserve the frozen policy. One eligible challenge per metric may overlap a
period, including completed/expired reservations; cancelled challenges release only
their unfinished reservation. Structural edits of future challenges recheck overlap.
All writes use existing authorization fences, workspace transaction/revision behavior
and optimistic edit versions. Simultaneous overlapping creates have one winner.

## Tracking semantics and bounds

Dates are inclusive date-only boundaries in the established application activity
timezone (currently Africa/Casablanca), shown in the form. Periods are at most 366
days; targets are positive and at most 10,000 (whole units except Focus). There may
be at most 20 open challenges. No historical backfill or existing research mutation.

The existing ResearchWrite transaction observes qualifying activity after successful
business commands. Bounded catch-up also covers pre-existing activity within a newly
chosen period. Source identities/receipts are persisted once, so subsequent removal
or reopening cannot erase or duplicate earned credit:

- Tasks: stable weekId:taskId, earliest firstCompletedAt or task-completion XP receipt.
  Two transaction-compatible bounded queries replace Activity's read-only union.
  Earlier receipts/markers are checked before assigning the challenge period.
- Focus: stopped non-break, non-discarded records, including independent research.
  Use confirmedMilliseconds when present, retained measured seconds for legacy records;
  effective corrections, task-entered duration and repeated time application do not
  increase progress. Integer-millisecond accumulation avoids floating-point boundary
  loss. Sessions must start and end within the period: partially overlapping sessions
  are conservatively excluded because retained state cannot reconstruct all intervals.
- XP: unique retained positive transaction IDs at awardedAt; deductions do not earn.
- Days: longest contiguous run of dates with existing task-based eligibility plus a
  distinct first task completion; protected-only dates do not qualify. No reward-
  protected streak day can extend challenge progress.
- Goals/checkpoints: retained firstCompletedAt/firstValidatedAt; later validation
  timestamps do not count again. Missing legacy first markers cannot be invented.

Focus timer commands inspect only Focus challenges; application/correction of task
time triggers no tracking. This prevents routine timer heartbeats from scanning other
challenge metric sources. No timer or network polling loop is added.

Each source query returns at most 200 unseen events; task receipt/marker results
are deduplicated within a maximum 400-row merge, then capped to 200. Credit insertion
is one ordered bulk write per challenge, not one round-trip per event. Daily runs
read at most 366 credited dates. At most 20 rows are processed per invocation. Large
retrospective batches catch up incrementally on activity/page entry; expired pending
tracking remains recoverable until drained. No unbounded collection materialization,
new background polling, broker or external infrastructure is introduced. Aggregates
have a ten-second command deadline. Completion stores target/progress/policy, credit
count/digest and a deferred distribution receipt; reservation control retains it
outside research-only restores for Phase 10.2 exactly-once issuance.

## Persistence, backup and deployment

Two additive collections: `personal_challenges` and `personal_challenge_credits`.
Startup creates scoped request/credit uniqueness, a partial reward-period reservation
index and status indexes, plus date indexes
on weekly task first completion, goal first completion and XP award time. Existing
records/indexes are not rewritten or dropped. No new configuration/dependency.
Deploy backend before frontend; allow existing createCollection/createIndex startup
permissions. SSE/Web Push and all provider/email settings remain unchanged.

V1/V2 research backup envelopes gain optional `challenges` history; old files remain
valid. Export includes progress and completion summaries, but not operational credit/
reservation control. Restore regenerates IDs/edit/request versions, cancels unfinished
rows, preserves completed/expired history and marks all restored records Personal with
zero eligibility. Existing operational reservations/credits are retained, preventing
research-only restoration from releasing an already-earned period for another reward.
Restored history is not resumable or reward-bearing. Full operational backups are
required to preserve live reward evidence/control. Older strict readers can reject
the new optional section; do not strip it silently or downgrade after new writes.
Older backend namespace allowlists can also refuse startup once these collections
exist. Prefer a compatible forward fix; do not delete collections or reward control
to force a downgrade. Before eventual release, retain a full operational backup and
verify collection/index startup permissions. No production change was performed here.

## UX and documentation

Challenges lives under Progress with Active, Templates, History and reserved Rewards.
One creation/edit form previews the server's policy, with compact motivational icons,
muted tier accents, measurable counters, deadline and personal reward. Native shared
modals, contextual errors, guarded submission, shared pagination and scoped callbacks
preserve accessibility/account isolation. Dashboard adds a compact read-only widget;
existing research-change synchronization is reused. F9-D1 removes repeated Camp
heading/context inside expanded management while preserving its summary and actions.

Help & Guide impact: a searchable Personal challenges section documents templates,
tracking, tiers, limits, date timezone, restore behavior and deferred rewards. The
Design System records challenge cards/form previews/widget patterns. No artwork generated.

## Verification and acceptance

Targeted policy tests cover all thresholds, manual exclusion, millisecond accumulation,
real dates/leap years, DST, period bounds and status derivation. Transactional isolated
tests cover overlap/idempotency, stale/ownership guards, automatic first-entity tracking,
Focus/break/discard exclusion, XP, protected dates, manual completion, pagination,
legacy research files, actual restoration and preserved overlap reservations.
The first run exposed unsupported transactional `$unionWith`; the corrected bounded
two-query path passed all six integration scenarios. No security/progression logic
was weakened. Browser layout/interaction results are recorded in the final report;
private screenshots/results live in `.artifacts/feature-10-1/`, never in commits.

Owner acceptance: create from a template/custom manual form; inspect tier previews
and activation locks; cancel/confirm manual completion and inspect history; check
all tabs, Dashboard, both themes/mobile and the single expanded Camp heading.

Actual results: 3 policy/scope unit results, 7 integration results (six scenarios plus
their parent), and one affected millisecond-Focus integration result passed: 11 total.
The focused browser flow passed three functional groups, then the affected layout
follow-up passed Dashboard/F9-D1 (163 requests, zero page errors) while reusing those
three checks. The follow-up corrected a fixture assertion to respect the existing
customizable Camp title; no business behavior changed. Final builds/declaration output,
scoped lint and formatting passed. The preserved port-4312 runtime was resumed using
its existing database/configuration, without reseeding or modifying its research data.

## Owner acceptance corrections D1–D8

Manual challenges now support optional `manualMode: "simple" | "measurable"` and
`manualUnit` (trimmed, required for measurable, maximum 40 characters). Simple
creation omits target/unit; the server stores target 1. Measurable creation requires
a finite positive target up to 10,000, including fractional units. Tracked metrics
reject manual-only fields. No mode is required for legacy clients or stored rows:
their original numeric target/history remains intact, with no invented unit. The
safe DTO presents these as simple completion with `manualLegacy: true`. Editing
metadata retains their stored target; explicitly choosing measurable tracking is
a structural change and preserves prior manual audit entries.

`POST /api/challenges/:id/progress` accepts `{ requestId: UUID, progress: number }`
with the existing If-Match edit version. Only owned, active, non-restored measurable
manual challenges accept values from zero to target. The transaction records the
from/to/unit audit in the existing credit collection and advances the edit version.
Reaching target does not complete a manual challenge: explicit guarded completion
is still required. Both modes are always Personal and confer zero functional rewards.
Backup validation accepts the additive optional metadata and preserves legacy data.
No new collection, index, configuration or migration is needed for these corrections.

Automatic live-action and explicit manual completions insert one deterministic
`challenge-completed:<id>` milestone in the same transaction. Existing presentation
claims enforce account/origin scope, exactly-once presentation and preferences.
The frontend uses the existing sound/confetti/reduced-motion queue, with the
dedicated Challenge completed label and medal. Existing feedback gates suppress
ordinary completion success before rendering. Reload/synchronize catch-up is
explicitly silent, including its bounded second tracking batch. Completed/restored
history cannot mint another milestone. This addition schedules no external email
or Web Push delivery and introduces no polling.

UI corrections: distinct muted tier medals, snowflake Freeze previews with unavailable
status, metric icons by counters, upcoming start countdowns, Dashboard widget within
the existing grid after prominent summaries, readable neutral icon controls and
omission of the entire duplicate Camp inline header/close. Standalone close controls
remain. Help & Guide and shared Design System patterns are updated.

Targeted correction evidence: 7 backend test results passed; backend build and
authenticated declaration build passed. Resuming the preserved runtime exposed a
missing authentication-startup allowlist entry for the two new challenge collections.
The minimal correction adds those exact namespaces; an additional targeted regression
checks successful startup with challenge collections and rejection of an unrelated
synthetic collection. No boundary check is disabled. Only the affected backend build/
declarations and new startup test are rerun after that fix. Earlier unaffected
metric/Focus/progression evidence remains valid. Correction browser evidence is isolated in
`.artifacts/feature-10-1/corrections/`. No production, live email, reward issuance,
SSE/Web Push activation, commit or push. Owner acceptance remains pending.

Focused browser assertions passed for manual creation/progress/completion, automatic
completion, inert cancellation, three durable presentation claims, DOM-observed absence
of ordinary completion-toast flashes and no reload/history replay. Dashboard/Camp
assertions and screenshots passed. A mobile-only follow-up passed with 163 requests
and zero page errors, reusing successful interaction assertions after the combined
synthetic harness hit its total asset-request ceiling. Theme-transition timing and
locale-specific decimal assertions were corrected in tests; no application change
was needed for those assumptions. Both themes' tier/icon styling and mobile layouts
were visually inspected. Shared sound/preferences/reduced-motion evidence is reused.

Final correction status: 8 targeted backend test results passed in total, scoped
backend/frontend lint and formatting passed, frontend build passed, and the affected
backend build/declarations passed again after the startup correction. The preserved
runtime resumed successfully on `http://127.0.0.1:4312` (backend `53154`), using the
same synthetic database without reseeding. No unresolved implementation blocker is
known. Manual acceptance: inspect tier/Freeze previews and upcoming dates; try both
manual modes and progress; confirm completion and dismiss/reload without replay;
inspect Dashboard placement, light-theme menus and expanded Camp. Functional rewards
remain unavailable pending Phase 10.2 and owner acceptance.
