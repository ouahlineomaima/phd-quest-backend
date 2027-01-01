# Feature 13 — historical analytics and forecasting

Phase 13.3 integration is now documented separately in PHASE-13.3.md; the UI deferrals below describe this phase's original accepted scope.

Local implementation only. Phase 13.3 UI integration, Feature 12 and automatic planning remain deferred.

## Calculation contract

- One global factor per trusted research workspace: sum of eligible actual task minutes / sum of eligible estimated task minutes. All retained historical weekly plans contribute; the current Sunday–Saturday week and future weeks are excluded using ApplicationClock and its application timezone.
- Eligibility requires a task currently completed, a positive finite estimate within the existing 1–1,440-minute domain and positive finite recorded actual minutes. At least 10 tasks across 2 distinct historical weeks are required. Factors below 1 are valid. The factor is not rounded before calculation; percentage deviation and forecast/recommendation values are returned to two decimal minutes. Floating-point noise at the exact capacity boundary is ignored; near-capacity warnings are not introduced.
- Ordinary trends separately sum valid estimates and all nonnegative finite actual task minutes, including pending work. Paired counts and paired sums are separate fields. Missing/invalid values never become invented observations. No tasks or durations are fetched into application memory for historical analytics.
- Future forecast = estimated minutes × factor. Ongoing forecast = all recorded task minutes + sum(max(0, estimate × factor − recorded actual minutes)) over incomplete tasks. Historical weeks return recorded statistics and null personalized forecast/recommendation values.
- Future suggested estimated budget = capacity / factor. Ongoing suggested estimated budget = max(0, capacity − recorded actual minutes) / factor; estimated reduction = max(0, remaining forecast − remaining capacity) / factor. This is a budget for remaining work, not an instruction to overwrite existing estimates. Already-recorded excess time is not presented as removable work.
- Missing estimates on remaining tasks suppress the personalized forecast. An already-completed task needs no remaining estimate. Insufficient historical samples suppress all personalized values. Empty plans and zero capacity remain valid.
- Estimated overload warns even without a factor. Forecast overload warns independently. Warnings are advisory; they do not change canConfirm or issue lists. Existing planning capacity restrictions and consequential-change decisions are preserved; this phase does not weaken established confirmation rules.

## Actual-time semantics and historical limitations

The authoritative workload source is each retained task's actualMinutes. Applying Focus duration already increments this field transactionally and exactly once. Do not add Focus session duration a second time. Breaks and unapplied/unlinked Focus sessions are not additional task workload. Task actual time can also be entered manually and existing completion flows can replace that total: this is task workload, not a Focus-only metric.

Each current stored task contributes once, not once per completion receipt. Reopening removes it from the eligible pair sample until completed again; edits, supported moves and restores are reflected on the next read. Existing unique workspace/week identity and guarded move/import/restore semantics prevent duplicate live task observations. No analytics receipts or cache survive a restore. Distinct tasks legitimately created through duplication remain separate observations.

Historical trends are retrospective snapshots grouped by the task's owning weekly plan, not an immutable time-of-work ledger. Moving pending work between weeks changes that attribution; completion time does not redefine the assigned week. Deleted/unretained tasks cannot be reconstructed. No synthetic historical data or immutable estimation-at-completion history is introduced.

## API contracts

`GET /api/weekly-plans/workload`

Authenticated, PLAN_READ, heavy_read policy, no CSRF fetch required. Query:

- date: optional real YYYY-MM-DD date identifying the selected week; defaults to application today.
- from/to: optional real dates filtering historical trend week IDs inclusively. Default is 12 weeks through current week start; maximum span 366 days. These filters never affect global factor eligibility.
- capacityMinutes: optional whole minutes 0–10,080, for an unsaved hypothetical week only. Saved plan capacity wins. Legacy saved plans retain the existing 360-minute fallback; unsaved weeks use Research Preferences unless explicitly overridden, including zero.

Response: asOf, timezone, currentWeekId, from, to, estimation, trends, plan. See workload.dto.ts for exact field names and nullability. Trend rows include ordinary estimatedMinutes/actualMinutes plus eligibleTaskCount and pairedEstimatedMinutes/pairedActualMinutes. No row is invented for a week with no retained plan.

The existing `POST /api/weekly-plans/planning/preview` additionally returns workloadAnalytics (null when no plans are projected), containing the shared global estimation sample and one forecast per authoritative proposed plan. Import merges therefore include retained task progress, newly proposed tasks and explicitly resolved capacity/estimate changes. The aggregate reads persisted history, never trains on proposed import data. Request commands, revision/digest proofs, conflict handling and confirmation writes are unchanged. Never use advisory output as confirmation authority or automatically retry a stale mutation.

## Performance and integration preparation

The existing workspaceId/weekId index bounds historical matching. One MongoDB aggregation uses projection/filtering and a facet for global totals and a bounded chart result; no full task-history materialization, writes, new collection, index, migration or dependency. Aggregation timeout is 5 seconds. Snapshot reads keep the plan, preference fallback and sample coherent. One aggregate serves every projected week in a planning preview. Errors fail explicitly rather than silently returning fake data.

Angular receives typed contracts and a ResearchApi.workload read helper using existing single-flight, account teardown and scoped recovery. No consumer invokes it automatically in this phase. Future Weekly Plan, Activity and Dashboard consumers should share one response for identical queries; do not independently recompute history or introduce polling. heavy_read cooldown is mapped explicitly without blocking session revalidation.

Each explicit read/plan preview still performs an indexed historical scan. Cost grows with retained tasks; there is no persistent cache because it would require reliable invalidation for edits, imports and restores. This phase adds no background scans. No load-test claim is made.

## Compatibility and Help & Guide impact

Additive response fields and a new read endpoint only; task, roadmap, research backup and weekly JSON v1/v2 schemas are unchanged. No stored counters, histories, rewards, XP or preferences are changed. Backend-first deployment is required before a future frontend starts requesting these values. No environment changes. Existing startup validators/index installers remain applicable.

Help & Guide impact assessed: no user-facing controls or advisory labels ship in 13.1/13.2, so existing in-app instructions remain accurate. Phase 13.3 must add concise workload/accuracy explanations, insufficient-data states and minutes/hours formatting without suggesting that forecasts enforce progress or change XP. No Help & Guide, AI prompt or Design System claim of available forecasting UI is added now.

## Verification

Existing authentication, Focus exactly-once application, accounting and import proof evidence is reused. All new database checks use the existing guarded harness with a fresh owned local synthetic database, memory email and no production configuration.

2027-01-01 results using the existing Node 24.22.3 runtime:

- 10 calculation cases passed. After adding floating-point tolerance for an exact 1.1-factor boundary, only the affected boundary case was rerun and passed. The other successful cases were reused.
- All 6 database/API scenarios passed across the initial and targeted continuation runs: historical sample isolation, chart/global independence, saved/default/zero capacity, reopened/edited/restored records, authentication/invalid-input rejection and read-only merged import forecasting. The first run reached the production-equivalent heavy_read account limit during repetitive fixture reads; test-only repeated reads were moved to the same service boundary. Only the two failing scenarios were rerun; application limits were not changed. Parent test totals are not additional unique scenarios.
- 1 frontend shared-read regression passed: two subscribers issue one request; heavy_read cooldown preserves unrelated reads/writes and identity probes.
- Backend normal compilation with declaration output and auth-target compilation passed. Auth compilation was repeated only after the exact-boundary calculation correction. Frontend production build passed once. Scoped lint and formatting passed for affected source/tests/configuration/documentation; diff whitespace checks passed.

The synthetic sample includes 15 eligible tasks across 3 historical weeks (including 2024 outside the selected chart range), malformed legacy observations, current partial task time and future work. No large-history load campaign, browser campaign, real email, production access, commit or push. Existing acceptance environments, research data and historical experiment files were preserved.
