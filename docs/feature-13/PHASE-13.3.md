# Feature 13.3 integration and release considerations

Frontend details: frontend docs/feature-13/PHASE-13.3.md. Accepted historical aggregation, eligibility, duration semantics, forecasts, warnings and preview proofs remain unchanged.

An additive GET /api/weekly-plans/workload field, estimatedPlanningBudgetMinutes, supplies capacity/factor for Activity's full-week budget. Null without sufficient history. The selected/current saved plan capacity wins. This intentionally differs from ongoing plan.suggestedEstimatedBudgetMinutes, which uses remaining capacity. Import UI uses existing preview analytics without another analysis request. No frontend statistical recomputation.

No collection, migration, index, dependency, worker or configuration changes. Existing workspace/week index, bounded facet output and five-second timeout remain. Each distinct explicit request scans retained history; no cache survives edits/restores. Existing heavy_read admission/cooldown applies. No full-history load benchmark claimed.

Deploy backend first. Existing frontends ignore additive fields. Preserve operational backup precautions; no destructive backfill, counter reset or restore. Weekly JSON v1/v2, research backup, roadmap, preferences, Focus application, XP/streak/reward/accounting records and security remain compatible.

Help & Guide impact: frontend instructions cover visible workload summaries, paired accuracy, historical attribution, chart filtering, remaining-work guidance and unchanged planning safeguards. AI prompts remain schema-compatible and unchanged. SSE/Web Push remain disabled.

Verification: accepted backend evidence reused; only affected read-contract scenario rerun. An ongoing 250-minute capacity at factor 2 returns full budget 125, versus remaining budget 75 after 100 recorded minutes. Backend build and scoped lint/format passed. Frontend/browser results are in its Phase 13.3 document. Owner accepted Phases 13.1–13.3 and F13-D1–D8: 8/8 final manual checks passed. Publication is authorized; see RELEASE.md for backend-first deployment and verified full operational backup prerequisites.
