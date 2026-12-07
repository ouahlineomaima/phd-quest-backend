# Feature 3.14, Part 1 — read-only Activity API

Local backend implementation only. Production, research schemas, collections, indexes,
backups and XP/streak write rules are unchanged. No backfill or migration is required.
The Activity frontend belongs to Part 2.

## Historical audit and metric rules

| Metric                   | Authority and attribution                                                                                                 | Historical coverage                                                                                                                                                                                                                                                                                                                        |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Streak eligibility       | Personally scoped `daily_activity.date` with `taskCompletionCount > 0`                                                    | Stored date is preserved. Any qualifying completion transition, including recompletion, counts for streak activity. Focus alone does not qualify.                                                                                                                                                                                          |
| Current / longest streak | Same contiguous-date rules as `daily-activity/business/services/streaks.ts`; today or yesterday may anchor current streak | Future dates ignored. MongoDB groups contiguous runs; no activity history array is loaded into Node.                                                                                                                                                                                                                                       |
| Earned XP                | Immutable `xp_transactions.amount` on `awardedAt`                                                                         | Recorded positive earnings only, including receipts for removed tasks; no task reward estimates, corrections or new rewards.                                                                                                                                                                                                               |
| Tasks completed          | Minimum of embedded `tasks.firstCompletedAt` and matching `task_completion` XP receipt, grouped by **weekId:taskId**      | One event per retained composite identity. Zero-XP tasks use their first marker. Reopening/recompletion never adds another first completion. A positive-XP receipt preserves a removed task. `completedAt`, status and daily completion counts cannot establish first completion and are not substituted.                                  |
| Completed Focus          | `focusedSeconds` on `endedAt`, stopped or pre-lifecycle legacy records, no `discardedAt`, `kind != break`                 | Includes independent sessions; excludes running/paused, discarded and standalone breaks. Embedded breaks/paused intervals were already excluded when Focus measured duration was persisted. Corrections (`effectiveSeconds`), applied task minutes and planned duration are not measured research time. No midnight splitting is invented. |
| Goal validations         | Retained goal `firstCompletedAt`                                                                                          | First recorded manual validation only, even after reopening/archiving. No inferred validation from 100% derived progress.                                                                                                                                                                                                                  |
| Checkpoint validations   | Retained checkpoint `firstValidatedAt`                                                                                    | First recorded validation only, even after invalidation. No inference from `completed` or latest `validatedAt`. Replaced/deleted roadmap history is unavailable.                                                                                                                                                                           |

The authenticated application uses **Africa/Casablanca**, supplied through the existing
ApplicationClock. Timestamp metrics use its local date, not a task's scheduled date,
week ID, correction/application date or browser timezone. Daily activity keeps its stored
historical date. There is no historical timezone ledger; interpretation under a different
future application timezone would require an explicit policy, not a silent rewrite.
Exact UTC boundaries are calculated with Node's IANA/ICU authority, including offset changes;
MongoDB timezone tables are not used for timestamp attribution. Weeks remain Sunday–Saturday.

There is no durable, authoritative journey-start field. Workspace creation, plan dates and
initialization/restore timestamps are not substituted. `journeyStart.date` is explicitly
the **earliest retained dated activity** across the above sources, or null if unavailable.
It is a coverage fallback, not a claim about the actual beginning of research.

Coverage is **partial / retained records only**. Old imports/backups can omit optional
history, and undated legacy completions cannot be reconstructed. Earliest markers are not
a full validation-transition log. Missing first markers, deleted zero-XP tasks, removed goals
and replaced checkpoints cannot be dated reliably. A recorded zero means no retained dated
records, not proof that no real work occurred. Never display missing coverage as an invented
complete historical zero. No schema change is needed for these documented recorded metrics;
complete historical reconstruction is unavailable without evidence that does not exist.

## Requests and access

All routes require a verified authenticated session, authoritative current workspace and
**all** existing `PROGRESS_READ`, `PLAN_READ`, `FOCUS_READ`, `GOAL_READ`, `ROADMAP_READ`
permissions. No client ownership parameters are accepted. Personal collections use both
user and workspace; workspace-owned plans/goals/roadmap use the trusted workspace. No
new permission grant or alternative authentication path is introduced.

```text
GET /api/activity/summary?year=2026
GET /api/activity/daily?from=2026-11-01&to=2026-11-30
GET /api/activity/daily/2026-11-18
GET /api/activity/daily/2026-11-18/events?type=all&page=1&pageSize=5
```

- `year` is required, four decimal digits, 1900–9998.
- Dates are real Gregorian date-only `YYYY-MM-DD` values, years 1900–9998.
- `from` / `to` required, inclusive, ordered, **1–366 days maximum**. Cross-year ranges
  and leap years are supported. Each view requests its own bounds; no global selection state.
- Event `type`: `all` (default), `xp`, `task`, `focus`, `goal`, `checkpoint`.
- `page`: integer 1–100000, default 1. `pageSize`: integer 1–50, default **5**.
- Unknown query fields, invalid dates/types/ranges and invalid pagination return 400.
  Missing/invalid authentication returns 401; missing workspace/permissions returns 403.
  Empty dates/history and out-of-range result pages return 200, not 404.
- Errors retain the existing `{statusCode, code, message, details, timestamp, path}` envelope.
  Validation uses `VALIDATION_ERROR` or `BAD_REQUEST`; database failures retain the existing
  sanitized global error behavior. There are no partial-success payloads.

## Exact response shapes (TypeScript notation)

```ts
type Metrics = {
  xpEarned: number; // XP points, positive recorded earnings summed
  tasksCompleted: number; // distinct retained first-completion identities
  focusSeconds: number; // measured seconds, not rounded minutes
  goalValidations: number; // retained first markers
  checkpointValidations: number;
};
type Day = {
  date: string;
  period: 'elapsed' | 'future' | 'before-history' | 'no-history';
  eligibleForConsistency: boolean;
  streakEligible: boolean | null;
  metrics: Metrics | null;
};
type Meta = {
  asOf: string; // ISO UTC request cutoff, not a historical snapshot
  timezone: string; // Africa/Casablanca in authenticated runtime
  today: string;
  from: string;
  to: string;
  inclusive: true;
  weekStartsOn: 0; // Sunday
  maxRangeDays: 366;
  journeyStart: {
    date: string | null;
    basis: 'earliest-retained-activity' | 'unavailable';
  };
  availableFrom: string | null;
  availableThrough: string | null; // today when retained history exists, else null
  coverage: {
    completeHistory: false;
    zeroMeaning: 'no-retained-dated-records';
    firstRecordedDates: {
      xp: string | null;
      task: string | null;
      focus: string | null;
      goal: string | null;
      checkpoint: string | null;
      streak: string | null;
    };
    taskHistory: 'first-markers-or-task-xp-receipts';
    validationHistory: 'retained-first-markers-only';
    focusDuration: 'measured-seconds-at-session-end';
  };
};
type Base = {
  meta: Meta;
  streak: { currentStreak: number; longestStreak: number }; // all retained eligible dates
  consistency: { activeDays: number; eligibleDays: number; percentage: number | null };
  totals: Metrics; // requested range, independent of event pagination
};
type DailyRangeResponse = Base & { days: Day[] }; // ascending date, one per requested day
type DailyDetailResponse = Base & { day: Day }; // no event list
type SummaryResponse = Base & {
  year: number; // requested year; totals/consistency apply to this year
  currentWeek: {
    weekId: string;
    startDate: string;
    endDate: string;
    dates: string[];
  }; // current application week, independent of selected year
}; // no days array; request yearly /daily for the heatmap
type EventResponse = {
  meta: {
    date: string;
    asOf: string;
    timezone: string;
    type: 'all' | 'xp' | 'task' | 'focus' | 'goal' | 'checkpoint';
  };
  items: {
    id: string; // stable public event key, opaque to clients
    type: 'xp' | 'task' | 'focus' | 'goal' | 'checkpoint';
    occurredAt: string; // ISO UTC
    label: string;
    xpEarned: number; // nonzero only for XP event
    tasksCompleted: number; // 1 only for task event
    focusSeconds: number; // measured seconds only for Focus event
  }[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number; // 0 when empty
    hasPrevious: boolean;
    hasNext: boolean;
  };
};
```

`elapsed` days contain all five numeric metrics together and boolean streak eligibility.
Future, before-history and no-history days have null metrics/eligibility, not fabricated
zeros. Range totals are zero when no dated records fall within the eligible period, while
coverage and consistency still distinguish unavailable history. Future records are excluded
using the captured request cutoff and stored streak dates are clipped at today.

Consistency = qualifying active days / elapsed days inclusive, intersecting requested
range (selected year for summary), earliest retained activity and today. Round to **two
decimal percentage places**; denominator zero returns null. It is evidence-based coverage,
not a revised streak rule. Recompletion can qualify a day without adding a first task or XP.

Events use `occurredAt DESC, id ASC` deterministic tie-breaking. A first task completion
and its XP receipt are deliberately different event types. Page overflow returns an empty
items array with the actual total and requested page; it is not silently clamped. Each
daily detail/range returns full aggregate totals independently of event page/filter.

## Query/index decisions and production implications

- Dedicated `activity/api`, `business/services`, `persistence/{repositories,interfaces}`
  module. No persistence model is added because no new records are stored.
- Five aggregate commands return at most 366 day buckets plus one earliest timestamp per
  metric. A sixth command returns bounded date flags and scalar streak statistics. No
  whole collections or full event arrays enter the service; no day-by-day N+1 queries.
- First-task history merges markers and receipts with scoped `$unionWith` / `$group`.
  Stable composite identity is essential, including the same task ID in different weeks.
- Event filters, sorting, count, skip and limit execute in MongoDB. `$facet` returns only
  the requested page and count. All-event union branches are independently scoped.
- Existing user/workspace prefix indexes and workspace indexes bound scans to the trusted
  scope. `activity_user_workspace_date_unique` supports daily date ranges;
  `focus_scoped_history` supports Focus history. Existing XP source uniqueness prevents
  duplicate earnings. First-marker aggregates may scan the scoped workspace's embedded
  tasks/checkpoints; full-history minima/streaks necessarily inspect retained evidence.
- No index is **required** for correctness and no DDL contract is changed. Consider a
  separately approved `{userId:1, workspaceId:1, awardedAt:-1, _id:1}` XP index only if
  production explain/latency evidence justifies it. No production query plan was sampled.
  An index release would require its own build/capacity review, not a data migration.
- All commands have a 15-second database budget and majority read concern. `$unionWith`
  is intentionally outside transactions (MongoDB prohibits it in transactions). Each
  command reads authoritative persisted state; `asOf` bounds event times but does not
  claim a single multi-command snapshot during concurrent edits/restoration. Reloading
  reconciles concurrent changes. No read advances revisions or finalizes timers.
- Existing MongoDB 8 / Atlas M0 aggregate operators are sufficient; no server upgrade,
  schema/index migration, backfill, persistent cache or new collection is introduced.
  [Atlas Free limits](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/)
  cap pipelines at 50 stages and prohibit temporary disk spilling. These pipelines remain
  below that stage limit and do not depend on disk spill. No live Atlas query/load test
  was executed; large-history latency/memory profiling remains a release precaution.

## Part 2 handoff / Help & Guide impact

Request yearly heatmap and monthly calendar ranges independently. Current week uses the
returned Sunday bounds; a rolling 12-week Dashboard range is 84 requested dates ending
today (or an explicitly selected Sunday-aligned range). All metrics arrive together, so
metric switches need no refetch. Frontend owns intensity thresholds, null/coverage visuals,
navigation state, selected-day details and event pagination.

**Help & Guide impact: assessed; user-facing updates carried forward to Part 2.** Explain
streak-eligible task transitions versus measured Focus/XP, first-completion deduplication,
the journey-start fallback, recorded-only zeros, validation-history limits, local date
attribution, consistency denominator and independent filters. Do not advertise the Activity
screen before Part 2 exists. Existing XP/streak/backup instructions remain valid; exports
and restore readers are unchanged. No frontend code is changed in Part 1.

## Verification

Focused tests live in `test/activity/activity.test.cjs`, using the existing owned UUID
database harness and synthetic identities. They cover strict/leap/date boundaries, IANA
offset changes, historical deduplication, source exclusions, consistency, real synthetic
task completion/reopening, authorization/isolation, bounded database pagination and
byte-identical research before/after all Activity reads. Final executed results are recorded
in the local implementation summary. No real research database is used by these tests.

```powershell
npm run build
# Existing local replica set, owned random test namespace only:
$env:AUTH_TEST_MONGODB_URI = 'mongodb://127.0.0.1:27017/phd_quest_auth_test?directConnection=true&replicaSet=rs0'
node --test --test-concurrency=1 test/activity/activity.test.cjs
npm run lint
```
