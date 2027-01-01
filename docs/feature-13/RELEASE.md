# Feature 13 — Smart Workload Planning release

Owner accepted Phases 13.1–13.3 and F13-D1–D8. Final manual acceptance: **8/8 passed**. Merged-import calculations were also explicitly accepted. Publication to main and main-to-production PRs is authorized; production merge/deployment still requires owner approval.

## Included and retained evidence

Global historical estimation factor, scoped weekly trends, future/ongoing forecasts, advisory overload/budgets and authoritative import projections. Frontend integrates Weekly Plan, import review, Activity and the existing Dashboard widget, including accepted deviation terminology, axes, dropdown, mathematical definition, tooltip and warning refinements.

Reuse PHASE-13.1-13.2.md and PHASE-13.3.md plus frontend equivalents: 10 calculation cases, 6 isolated database/API scenarios and 1 shared-read case; 6 focused UI cases, 1 affected read-contract scenario and 9 browser scenarios; correction coverage includes 4 focused tests and 7 browser groups. Some cases/parent test results overlap: these are not additive unique-test totals. Builds and scoped quality checks passed. Dense/cross-year chart checks used synthetic UI response fixtures, with actual paired totals retained; no production dataset/load benchmark was performed. Owner manual acceptance is distinct from automated coverage. No repeat local campaign is required for publication; investigate actual CI failures only.

## Compatibility and operations

- Additive authenticated GET /api/weekly-plans/workload, optional workloadAnalytics on existing planning previews and additive estimatedPlanningBudgetMinutes. Existing consumers ignore additional fields; new frontend requires the matching backend. Import commands, validation, revision/digest confirmation and capacity rules are unchanged.
- No new environment variables, dependencies, collections, indexes, migrations or destructive backfills. Existing scope/startup validator/index tooling remains unchanged. Reuse the workspace/week index; analytics are bounded snapshot reads with a five-second aggregation timeout.
- No writes to research records, preferences, task actual time, XP, streaks, achievements or challenge/reward/competition accounting from analytics. Applied Focus duration is not counted twice. Weekly JSON v1/v2, roadmap and backup formats remain unchanged.
- Existing polling schedules/coordination remain unchanged. New analytics use explicit reads and existing refresh/recovery triggers, never a new polling loop. Import reuses preview analytics. Existing rate limits remain; no persistent analytics cache survives edits/restores. Keep all SSE and Web Push disabled settings unchanged, along with current email settings, caps, offsets and secrets.
- Limitations: retained-task weekly attribution is retrospective; deleted data cannot be reconstructed. Display rounds to minutes while backend comparisons retain precision. Chart filters do not change global calibration; personalized values are omitted when unavailable.

## Owner deployment sequence

1. Before any production deployment, create a **fresh full operational database backup using established tooling**, covering research, authentication/workspaces, social, notifications/outbox/control, activity, preferences, streak history/protection, challenges/rewards/penalties and receipts. Verify archive integrity, scope and recovery access; record timestamp/checksum securely outside Git. A research-only export is insufficient. Do not reset production counters or restore synthetic fixtures.
2. Record exact current Live backend/frontend revisions and deployment IDs for rollback. Fetched production Git references are comparison baselines, not proof of the running deployment. Preserve auto-deploy protections and all existing configuration.
3. After owner approval and green PR CI, merge/deploy **backend first**, selecting the approved release commit and existing startup command/validator/index tooling. Require healthy startup and normal authenticated workload reads before proceeding. No installer changes or migration commands.
4. Only after backend acceptance, merge/deploy frontend. Preserve the existing application origin and all production bindings/settings. Do not activate SSE, Web Push or change email delivery policies.
5. Perform the non-destructive smoke checklist below. The full operational backup and separate deployment approval remain release prerequisites; this publication task does not create/access a production backup or deploy anything.

## Non-destructive production smoke checklist

- Confirm expected Live revisions, health and existing startup/scope/index checks.
- Read existing current/future/historical Weekly Plans: ordinary totals remain; personalized forecasts appear only when eligible, and historical weeks have no forecasts. Do not create/complete/reschedule tasks or change capacity to force a state.
- Open Activity Workload, inspect available periods, deviation, axis/week-start labels and paired definition. Filters leave calibration unchanged; do not claim coverage for states absent from the real account.
- Open Dashboard: existing daily workload chart/interactions and links remain. Compare light/dark/mobile and keyboard/touch tooltip dismissal where feasible.
- If useful, preview an existing owner-approved JSON and cancel; never confirm an import during smoke testing. No preference writes, reward manipulation, time changes, fixture creation, restore or test email. Rely on accepted local evidence for unavailable production scenarios.

## Rollback and closure

If only the frontend fails, revert it to its previous accepted deployment and retain the additive backend. For backend issues, prefer a compatible forward fix; otherwise roll back frontend first (or together under owner control) before restoring the previous backend. This feature introduces no data migration to reverse; **do not restore a database backup merely to revert analytics/UI**, as that could discard unrelated valid activity. Preserve newer operational semantics from Features 10/11 and never downgrade further than their compatible accepted baseline without review.

Help & Guide and Design System were updated; weekly AI prompts/JSON schemas remain compatible and unchanged. Feature 12, Paste JSON, automatic scheduling/carryover/review management, SSE and Web Push activation remain deferred. Private fixtures, credentials, guides, screenshots, logs and historical experiment directories are excluded. No unresolved functional blocker is recorded; backup verification and owner merge/deployment authorization remain outstanding operational prerequisites.
