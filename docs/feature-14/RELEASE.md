# Feature 14 - Weekly Review release

Owner acceptance is complete: **19/19 functional checks passed; F14-D1-D5 fully accepted**. Publication to main and main-to-production PRs is authorized. PR merge, production backup access, configuration changes and deployment require separate owner authorization.

## Included evidence and release scope

Weekly review drafts/completion, optional reflections/satisfaction, immutable completion summaries, completed-reflection editing, guarded week navigation, six compact metric cards and existing-worker weekly reminders. Help & Guide and Design System match the accepted clipboard entry, arrow return, compact writing fields and exact success feedback.

Reuse `IMPLEMENTATION.md`: 7 backend scenario groups (8 Node results including the parent), 4 original frontend cases plus 1 final toast case, 5 original browser groups and 3 focused UI correction groups. These are separate evidence batches, not additive unique scenario totals. Backend build including declarations, frontend production build, scoped lint and formatting passed. Owner acceptance is distinct from automated coverage. No additional local campaign is required for publication; investigate actual CI failures only. Hosted delivery and production operation were not tested during implementation.

## Compatibility and operations

- Optional `weekly_plans.review` is embedded in its existing plan. Absence means Not started; no backfill is required. First completion stores the authoritative summary and completion timestamp in the same authorized transaction. Reflection/satisfaction edits cannot change them. Saved plans and weekly JSON import v1/v2 contracts remain compatible.
- Additive authenticated GET/POST `/api/weekly-plans/:id/review` and plan response metadata. POST retains CSRF, permission/session revalidation, revision conflicts and transaction fencing. An authorization-equivalent neutral write path avoids gamification reconciliation: no XP, streak activity, achievement, challenge or reward effect from reviews.
- New backend accepts older research backups without reviews; newer backups retain review answers, revision, dates and frozen summaries, with strict nested validation. Restore remaps plan IDs consistently. Restoring an older backup without reviews intentionally restores Not started. Existing safe plan deletion removes its embedded review; stale reminder delivery is rejected.
- No new dependencies, collections, indexes, environment variables, migrations or destructive backfills. Deploy the matching compiled backend and existing `scripts/start-production.cjs` / research persistence startup tooling. Production identity/replica-set/scope checks and existing validator/index installation stay enabled. The optional Mongoose plan schema and updated backup validator recognize reviews; no new MongoDB collection validator or index installation command is required. `start-production.cjs --check` validates configuration only, not database readiness.
- Reuse the existing bounded reminder discovery/delivery worker, preferences, quiet hours, channel permissions, cooldowns and budgets. No new polling loop or worker. Saturday 18:00 is the default in the reminder timezone; saved time/channel preferences remain authoritative, including legacy shared-time settings. Only relevant current saved weeks are eligible. Completion suppresses pending work, delivered history remains, and user/workspace/week occurrence keys prevent replay after restore.
- Keep all existing settings/secrets, email policy/caps/offsets and disabled SSE/Web Push flags unchanged (`REALTIME_ENABLED` and `NOTIFICATIONS_PUSH_ENABLED` remain disabled). No real email, provider configuration or external delivery test is part of publication.

## Owner deployment sequence

1. Create a **fresh verified full operational database backup** with established tooling before deployment. Cover every existing collection: research (including embedded reviews), authentication/workspaces, preferences, social, notifications/reminders/outbox, email/security/control counters, activity/streak history, challenges/rewards/penalties and receipts. A research export alone is insufficient. Record timestamp, integrity checksum, complete scope and protected recovery access outside Git; preserve existing backups. Do not restore synthetic fixtures or reset counters.
2. Record the actual currently Live frontend/backend commit and deployment IDs for rollback. Fetched Git production refs are comparison baselines, not proof of running revisions. Publication review baselines: backend `46680a91128f2e25d1d251450588f62a721c82d3`; frontend `0e78b42a7fc32df004b71b4dbb4641d0847899f6`. Their application trees matched the accepted main baselines before Feature 14; production-only history consisted of prior release merge commits.
3. With green PR CI and separate owner approval, merge/deploy **backend first** using the approved release revision and unchanged production startup/configuration. Require healthy startup, successful existing ownership/scope/validator/index checks and normal authenticated reads. Allow the normal deployment to finish replacing the older backend before exposing review writes through the frontend. No migration or special service-stop cutover is required.
4. After backend acceptance, merge/deploy frontend with the existing application origin and bindings. Keep the backend-only window short: a newly due review reminder can link to a route unavailable in the older frontend. Preserve all delivery/security settings; no new activation switch is needed.
5. Perform only the non-destructive smoke checks below. No production action is authorized by this publication preparation.

## Non-destructive production smoke checklist

- Confirm actual Live revisions, health and successful existing startup checks; confirm SSE/Web Push remain disabled.
- Read an existing saved current/historical week: planning/task data remain available; the correct Start/Continue/View review action appears with clipboard styling. Future/unsaved weeks have no review action. No review badge appears on Weekly Plan.
- Open a review read-only: six summary cards, optional unselected rating where absent, reflection layout, breadcrumb/back link and selected-week return work. If an existing completed review is available, read its original completion date/summary without editing it.
- Inspect notification settings without saving: Weekly review is available with its saved Saturday time, timezone and channels. Do not force a reminder or send a test email.
- Check representative light/dark/mobile presentation and keyboard focus where feasible. Do not create/complete reviews, tasks or goals, alter preferences, import/restore data or manufacture activity for smoke testing. Rely on accepted synthetic evidence for unavailable lifecycle, concurrency and delivery states.

## Rollback and deferred work

Prefer a compatible forward fix after review metadata is persisted. The old strict backend/backup validator may reject review-bearing plan replacements or backups; do not strip metadata or reset records to force a downgrade. If frontend-only rollback is needed, keep the additive new backend. Backend rollback requires compatibility review and frontend rollback first/together under owner control; never restore a database merely to revert the UI because it would discard unrelated valid work. Preserve all existing accounting and histories.

Feature 15, Feature 20 mobile hamburger/sidebar behavior, Clear rating button styling and other deferred refinements remain out of scope. Synthetic fixtures, private guides/configuration, screenshots, logs and historical feasibility material are excluded from publication and preserved locally. No confirmed functional release blocker is recorded. Fresh backup verification and explicit owner merge/deployment authorization remain operational prerequisites.
