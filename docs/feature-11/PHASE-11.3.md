# Phase 11.3 - streak integration and final refinements

Owner acceptance complete; see RELEASE.md for the 16/17 manual result and unvalidated historical-count/unit/date distinction. Phases11.1/11.2 and F11-D1-D4 accepted. F11-D6 uses24px before the draft heading and right-aligned Discard/Save (Save last), with responsive wrapping.

## Milestones and delivery

Weekly thresholds:2,4,8,12,26,52, centralized next to unchanged daily thresholds. Only an actual qualified closed week increments and crosses a threshold. Each weekly threshold has a unique owner-scoped operational receipt, distinct from existing daily notice identities. Receipt, state and notification are committed together under the existing account fence. Mode switches/resets never clear them. No XP or functional reward is issued.

Existing current and archived weekly bests receive silent watermarks once; older catch-up crossings are also suppressed. Only a newly qualifying latest closed week can create a live milestone. All reconciliation entry points retain existing global delivery flags and category opt-ins. Notices use the existing notification/celebration claims, preferences, sounds/confetti and outbox, including email budgets. SSE and Web Push remain disabled. No new timer or polling service.

## Activity contract

GET /api/activity/streak-history?mode=daily|weekly&page=1&pageSize=5 (mode optional, page1..100000, pageSize1..20). Existing authenticated workspace/read permissions; no CSRF for GET. Bad filters/pagination400, no session401, forbidden workspace/permissions403. Response: reconciliationPending; current{id,mode,unit,from,to,current:true,finalCount,longestCount}; items[] with the same fields and current:false; pagination{page,pageSize,total,totalPages}. Dates are inclusive application-calendar dates. Current finalCount means current confirmed run; historic finalCount is the run when the segment ended. from:null explicitly means unavailable. Unit is days or weeks, never combined. Items exclude current and are sorted endedAt descending with _id descending tie-break; count/skip/limit run in MongoDB.

Activity daily responses add optional weeklyStreak{from,to,status,activeDays,requiredDays}. Status=qualified|protected|unsuccessful|ongoing. Calendar requests query whole intersecting weeks (max54 for366days), including boundaries outside the selected month/year. Protected flags now cover every day in the protected week. Daily activity, metrics, consistency and heatmap values remain actual records. Calendar weekly edge/badge is separate from the primary actual flame/circle/rest indicator; inactive protected days are never shown as activity. Historical daily weeks retain their old appearance; current open weekly periods remain ongoing even after the numeric target is met.

Activity history uses the existing segments/state, with legacy starts from earliest retained actual activity and stable mode-switch IDs for later starts. Current/upcoming preferences and all accepted accounting remain unchanged. Dashboard reuses existing gamification state for mode/units, current-segment longest, coffee allowance and weekly qualification; no extra Dashboard request.

## Reminders

Daily: existing run, no activity today and no remaining rest allowance. Weekly: existing run, Saturday and incomplete target. Suppress completed targets, zero runs and incomplete reconciliation. Available Freeze protection gets an informational protection title/description, distinct from an unprotected at-risk warning. Discovery and pre-delivery eligibility share the same policy; content rechecks the available inventory. Existing preference times, timezone, quiet hours, deduplication, expiry and worker apply. No daily deductions are introduced for weekly mode.

## Persistence, indexes and deployment

No new collection or destructive migration. New weekly milestone receipts and one initialized flag live in existing personal_challenge_credits. Existing source uniqueness enforces idempotency. Additive index streak_segment_history={workspaceId:1,userId:1,kind:1,endedAt:-1,_id:-1} supports scoped sorted history pagination; use matching backend startup validator/index installer. Actual events/research records are unchanged. Research-only restore continues excluding operational controls, so segments, spent protection, preferences and milestone watermarks survive. Full operational database backup is required for disaster recovery.

Backend first, confirm healthy scope/index startup, then frontend. No environment additions or changed caps/secrets/opt-ins. Preserve SSE/Web Push disabled flags. Older pre11 backends do not understand weekly operational semantics; prefer a compatible forward fix over an unsafe downgrade. An older frontend can ignore additive fields, but a new frontend needs the history endpoint. No production action authorized or performed.

## Evidence and acceptance

Backend: ten passing results (integration parent plus seven focused cases and two reminder-policy cases), covering all six thresholds, no rewards, mode-switch deduplication, current/archived watermark suppression, protected week non-increment, paginated scoped history and year-spanning protection. Long thresholds use valid isolated settled-state snapshots rather than a prolonged52-week simulation. Frontend: five affected cases passed. Builds/auth-target generation and scoped quality checks passed; previous preference, authentication, accounting/concurrency and restoration evidence reused.

One extra account was added using existing memory-email verification and guarded planning/task commands; one established synthetic grant fixture creates historical Freeze protection. Existing accounts and research data were not reset. Acceptance remains http://127.0.0.1:4312; private guide backend .artifacts/feature-11/ACCEPTANCE.private.md. Use the private history acceptance account for four current weekly weeks, an older two-week segment, separate daily segments and exactly-once2/4-week notices. Compare existing the private daily acceptance account. Historic milestone notices stay in history without replaying celebrations on reload.

Manual: inspect Settings spacing/actions; switch Daily/Weekly history tabs in Activity; select November2026 to compare qualified weeks, the protected15-21week and subsequent daily segment; inspect current ongoing cross-year week; compare Dashboard units/rest/qualification in both accounts and themes/mobile. Reminder eligibility and boundary-driven milestone publication are automated, without sending real emails or advancing the live acceptance clock.

Help & Guide, Design System and frontend implementation documentation updated. F11-D5, D29-D32, achievements redesign, global competitions, Features12/13, SSE and Web Push remain deferred. No commits, pushes, deployment or production access.

Final browser evidence: six focused UI checks passed across preserved partial and continuation receipts (the harness was corrected to inspect actual-day state rather than a dynamically bound icon attribute). Two additional targeted checks confirmed singular Dashboard longest units for1day/1week after that wording correction. Screenshots cover Preferences spacing/actions, history/calendar and daily/weekly Dashboard in light/dark/mobile. No JavaScript or API500 errors were observed in completed passes. Final scoped lint/format/diff checks passed. Final builds/auth declarations passed; successful unaffected suites were not rerun. No unresolved implementation blocker. Final owner acceptance and its coverage limitations are recorded in RELEASE.md.
