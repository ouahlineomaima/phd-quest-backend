# Feature 11 - Personal Settings & Customization release

Owner accepted Phases 11.1-11.3 and corrections F11-D1-D4/D6. Final manual acceptance: **16/17 checks passed, no defects reported**. Historical streak counts, units and dates were **not manually validated**; their coverage comes from the existing targeted automated and browser evidence. This is not a17/17 manual pass. Publication preparation is authorized; production merge/deployment require separate owner approval.

## Release notes

- Research Preferences: global new-plan weekly capacity default, daily/weekly modes, flexible0-3 rest days, effective/upcoming Sunday settings, edit/cancel/discard and shared feedback. Existing explicit weekly-plan budgets remain unchanged.
- Durable daily/weekly streak settlement, rest-first daily protection, one-Freeze weekly protection, mode-separated history and once-per-account weekly milestones without extra XP/rewards.
- Activity history/calendar, header and Dashboard show effective units, actual activity, rest allowance and weekly qualification. Mode-aware reminders preserve existing delivery preferences and safeguards.
- Challenges sign-out teardown guard corrected; active draft protection and fail-closed authentication remain intact. F11-D6 spacing/actions accepted.

## Verification retained

See PHASE-11.1-11.2.md and backend PHASE-11.3.md. Evidence is reused, not a new release test campaign:

- 11.1/11.2:10 new backend policy cases (11results including parent),7 affected legacy reward cases and3 frontend cases.
- D1-D4:8 frontend/auth cases,3 backend rest-view cases and targeted repeated sign-out/account-switch browser evidence.
- 11.3:10 backend results (integration parent,7 focused integration cases,2 reminder cases),5 affected frontend cases and focused browser coverage of layout, history, calendar, mode-aware Dashboard, themes/mobile and singular units. Some frontend cases overlap prior phases; these counts must not be added as unique tests.
- Both builds, auth declaration/target generation and scoped lint/format passed. Historical segment counts/units/dates were exercised automatically and in browser checks, not independently confirmed by the owner. Long weekly thresholds use isolated settled-state snapshots, not a prolonged52-week simulation.

## Backup and deployment - owner actions after PR approval

1. Preserve previous deployed revisions as rollback references. Prepare a **fresh full operational database backup** and verify archive integrity/recovery access using established tooling. Include all research, auth, workspace, social, notification/outbox, challenge/reward/penalty, preference, streak-state/history/policy/protection and milestone records. A research-only application export does not cover operational recovery.
2. Merge/deploy the **backend first**, using matching startup scope validator/index installer. The additive index **streak_segment_history** is workspaceId:1,userId:1,kind:1,endedAt:-1,_id:-1 on personal_challenge_credits. Preserve existing indexes, record identities and counters. Do not run an older installer against the new backend.
3. Require healthy startup and successful scope/index checks, then normal authenticated reads. Existing users keep daily/zero-rest unless explicitly changed; long histories reconcile in bounded batches. Never reset cursors or force historical settlement.
4. Only then merge/deploy the frontend. No new environment variables, changed caps/offsets/secrets, destructive migration or research backfill. Preserve existing SSE and Web Push disabled flags and all notification/email opt-ins.

Research backup/import schemas remain compatible. Research-only restore intentionally preserves operational preferences, spent protection, histories and milestone receipts. Actual activity, XP, achievements, challenge and competition metrics remain independent of personal streak preferences.

## Rollback precautions

Pre11 backends do not understand weekly protection semantics. Once new operational records exist, prefer a compatible forward fix; do not blindly downgrade, restore an older research export over operational state, reset inventory/receipts or replay migrations. An older frontend can ignore additive backend fields; a new frontend requires the history endpoint. Any full operational restore requires owner-reviewed data/recovery impact and separate authorization.

## Non-destructive production smoke checklist

- Confirm health/startup validator/index success and expected backend revision; verify frontend revision after backend acceptance.
- Sign in normally and inspect existing Settings current/upcoming configuration without saving or cancelling it.
- Read header, Dashboard and Activity history/calendar in both modes where already configured; inspect units, available dates, actual activity and protection indicators. Do not claim historical counts were manually verified until the owner explicitly checks them.
- Confirm existing research pages load and research records remain visible; compare themes/mobile. No task completion, validation, import/restore, challenge/reward manipulation or synthetic fixture creation in production.
- Sign out and sign in normally, including leaving Challenges. Do not send a notification test email or force reminders/milestones. Ordinary due reconciliation during normal reads is expected; never manipulate clocks or preferences to trigger it.

Deferred: F11-D5 light-theme brightness; D29-D32; achievements redesign; global competitions; Features12/13; SSE and Web Push activation. No unresolved functional release blocker was identified in accepted evidence. Fresh backup and deployment authorization remain owner prerequisites.

Help & Guide impact: updated in-app settings/streak/history/reminder instructions and Design System. Private guides, evidence, screenshots, synthetic acceptance data, secrets and Feature6 experiments are excluded from publication. No production access, real email, PR merge or deployment is part of this publication task.

## Publication CI correction

Backend CI exposed test-only setup assumptions: the new unit cases imported dist-auth although the CI unit stage compiles dist, and three legacy plan-import cases lacked the now-required read-only preferences connection mock. Imports and scoped mocks were corrected; production code, preview/confirm proofs and security checks were unchanged. Only the affected cases and scoped test quality checks were rerun locally.
