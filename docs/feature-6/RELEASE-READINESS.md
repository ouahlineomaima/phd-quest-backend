# Feature 6 final release readiness

Feature 6 is closed on the owner-confirmed 29 December 2026 production deployment and feasible non-destructive smoke acceptance. See [final closure and evidence boundaries](RELEASE-CLOSURE.md) for verified release revisions, owner-confirmed behavior, backup coverage and unconfirmed live activation details. The operational procedure below is retained for reference, not an instruction to repeat deployment or tests.

## Approved email policy

Keep UTC daily total/normal caps and the authentication reserve. The existing `AUTH_EMAIL_MONTHLY_LIMIT` and `AUTH_EMAIL_NORMAL_MONTHLY_LIMIT` names now mean **trailing 32-day** total/normal caps (defaults 2400/900), not provider billing months. Defaults remain daily 80, auth reserve 50 and normal daily 30. Normal delivery cannot spend authentication headroom. An indexed aggregate of durable debits in the existing `auth_security_controls` collection supplies the rolling total; no collection or research schema migration is needed. Each new charged attempt remains counted until exactly 32 x 24 hours later. Expiry is a query boundary, not dependent on TTL deletion.

A shared transactional write fence serializes reservations across instances before the aggregate. Daily charges, rolling debit, idempotency receipt and pacing reservation commit atomically before the provider call. UTC midnight does not reset rolling usage. Restart, reset-day/time changes and offset edits do not reseed initialized budgets. Known HTTP 429 rejection retains its charge: a safe later retry reuses one live rolling debit and extends its coverage from the latest attempt; an expired debit must reserve capacity again. Receipts retain ambiguous outcomes and are never blindly replayed. Authentication still uses the same durable priority path.

Provider limits remain independent. Existing cooldown deadlines are never shortened. A known daily rejection waits until UTC midnight (or an already longer shared cooldown); monthly quota rejection waits at least an hour or longer Retry-After, without guessing a provider reset. Other failures preserve at least the existing one-minute cooldown. Deferred notifications recheck source, workspace and preferences; recovery beyond explicit source expiry marks work obsolete and retains history. Unknown/ambiguous provider outcomes are not automatically resent.

This is an application safeguard, **not a guarantee of provider quota availability**. Inbound messages, other applications/team senders and provider policy can consume untracked quota. Keep PAYG off and existing headroom. No provider usage/reset API or anniversary synchronization is required for the continuing rolling policy.

## Conservative one-time cutover

`email-rolling-control` permanently pins `rolling-32-v1`. First initialization atomically bridges retained legacy budgets and offsets, without modifying or deleting their original documents:

- Known legacy day totals live until that day's end plus 32 days (conservatively up to 33 days after a send).
- Monthly totals not fully explained by retained whole-day coverage, unknown timestamps/classifications and unattributed initial offsets become conservative carry debits for another full 32 days. Missing normal classification counts against normal headroom too. Overlapping/partial periods may count more, never intentionally restore capacity.
- A prior activation with no retained budget history holds the full configured caps for 32 days. Invalid counters, excessive retained legacy rows (over 256), a missing marker alongside rolling records, or clock rollback fail closed. Do not delete controls to recover capacity.
- The original usage offsets are bootstrap/migration inputs only. Preserve them; do not zero/reconfirm them merely to enable delivery. Fresh production bootstrap still requires confirmed offset fields/current initial UTC day; this is distinct from continuing provider-month synchronization.

Production migration is default-off unless `AUTH_EMAIL_ROLLING_MIGRATION_APPROVED=true`. Set it only after all old-version senders have stopped. Once the marker exists, returning the flag to false does not reseed or disable the active policy. The first budget availability/reservation call performs the bridge before any provider call. No separate historical backfill or database reset is required. Migration may temporarily exhaust budgets, including authentication mail; existing-account password login is unaffected. Do not raise limits/reset records to avoid this deliberate hold.

**Mixed old/new email senders are unsafe:** old code cannot honor the new rolling fence. Suspend/quiesce the old backend before cutover, and do not run an old binary as a parallel worker. Preserve the full security-controls collection, original budget/control rows, receipts and notification outbox together during recovery. Research-only exports do not cover these records. The owner subsequently supplied a full-coverage compressed database archive; integrity and remaining recovery limits are recorded in RELEASE-CLOSURE.md. Automated encrypted/restore-tested operational backup tooling remains deferred. This preparation step performed no production database access or migration.

## Initial production staging configuration (retained reference)

Backend additions:

```dotenv
NOTIFICATIONS_EMAIL_ENABLED=false
AUTH_EMAIL_ROLLING_MIGRATION_APPROVED=false
NOTIFICATIONS_PUSH_ENABLED=false
REALTIME_ENABLED=false
AUTH_PENDING_CLEANUP_MODE=disabled
```

Keep actual deployed cap amounts unchanged. For an installation using the accepted defaults:

```dotenv
AUTH_SECURITY_MODE=enforce
AUTH_EMAIL_DAILY_LIMIT=80
AUTH_EMAIL_AUTH_RESERVED=50
AUTH_EMAIL_NORMAL_DAILY_LIMIT=30
AUTH_EMAIL_MONTHLY_LIMIT=2400
AUTH_EMAIL_NORMAL_MONTHLY_LIMIT=900
AUTH_EMAIL_PROVIDER=resend
AUTH_EMAIL_FROM=PhD Quest <notifications@send.phd-quest.com>
```

Preserve `AUTH_RESEND_API_KEY`, database URI/identity, encryption/proxy/rate keys, OAuth, origins, registration/Turnstile policy and all other security settings. Preserve `AUTH_EMAIL_USAGE_CONFIRMED=true`, `AUTH_EMAIL_INITIAL_DAY` and the four `AUTH_EMAIL_INITIAL_{DAY,MONTH}_{USED,NORMAL}` bootstrap offsets. They are not periodically updated. Do not invent current provider usage or clear durable counters. `AUTH_RESEND_TEST_RECIPIENT` stays absent in production. No new frontend secret or Pages binding is needed; keep the existing HTTPS origin and REST proxy.

Obsolete active-policy settings: `AUTH_EMAIL_MONTH_START_DAY`, `AUTH_EMAIL_MONTH_RESET_TIME_UTC`, `AUTH_EMAIL_INITIAL_MONTH_START`. They may remain valid legacy values during rollout; parsing stays backward-compatible but they no longer grant/reset monthly allocation. They may be removed after cutover without changing usage. Do not remove usage-offset amounts or old database rows. Do not configure VAPID keys. Preserve frontend realtime default-off configuration and do not enable proxy streaming.

## Retained deployment, activation and rollback procedure

1. Obtain separate release authorization. Review/stage only approved application/docs/tests, exclude protected artifacts, and follow main-to-production PR/CI workflow. Preserve experiment branches and evidence. Take the best available protected operational backup; explicitly retain the accepted recovery limitation if only a research export is available.
2. Stop old backend email writers/instances during the backend-first cutover. Deploy this backend with automatic notification email, Push and realtime off, cleanup disabled and migration approval false. Startup adds the non-unique `{kind:1, until:1}` index `auth_email_rolling_window` to the existing security-controls collection; allow normal application index permissions and operational notification validators/indexes from the Feature 6 foundation. No destructive research migration/backfill.
3. After confirming no old binary remains, set **only** `AUTH_EMAIL_ROLLING_MIGRATION_APPROVED=true`. The next legitimate budget check atomically preserves legacy usage before any send. Inspect the marker/carry/cooldown status through existing restricted operator access when needed; a temporary mail deferral is not permission to reset it. All senders must use the same database and limits.
4. Deploy the matching frontend after backend health/auth checks. Its optional availability metadata is backward-compatible; it shows paused email without changing preferences. Keep Web Push hidden and disabled and SSE suspended indefinitely.
5. With the approved cutover complete and separate production activation approval, set **only** `NOTIFICATIONS_EMAIL_ENABLED=true`. Even if no auth email has initialized the marker yet, the first notification reservation must complete the guarded bridge first. Both service gate and saved per-category opt-in are required. Production startup rejects notification email enabled while `AUTH_SECURITY_MODE` is not `enforce`, so the staged security-off configuration cannot bypass the budget wrapper. Do not reenroll subscriptions or replay historical notifications. The migration-approval flag may later be returned to false after confirming the marker. Keep other settings/counters unchanged.

Emergency optional-email shutdown: `NOTIFICATIONS_EMAIL_ENABLED=false`. Authentication emails and in-app history remain independent. A failed activation, ambiguous provider receipt or missing/inconsistent controls requires stopping external delivery and a compatible forward fix, not a forced retry.

Frontend rollback can retain the new backend. **Do not downgrade an email-sending backend after rolling initialization:** old versions ignore rolling metadata and can overspend. Keep writers stopped until a compatible forward build exists; never remove the marker, restore only selected counters, replay pending leases, or silently strip Feature 6 metadata. Restore operational data only as a coherent reviewed recovery set; research-only restoration cannot reconstruct quota or delivery guarantees.

## Retained smoke checklist (not a record of executed checks)

- Health, existing-account login, workspace/account isolation and ordinary REST remain healthy; realtime and Push stay disabled.
- Notification history/unread/actions and saved preferences work; email availability matches the release gate. No Push UI or subscription traffic.
- With owner-approved synthetic activity, one in-app reminder/milestone uses the accepted deduplication and quiet rules. Reuse prior accepted sound/Desktop evidence.
- A legitimate budgeted action retains old usage and creates the permanent rolling marker once; no overlapping legacy allocation. Observe sanitized deferral/cooldown status if capacity is exhausted.
- Automatic email only after activation and opt-in. No repeat of the already accepted real-email test is required. Emergency optional-email disable preserves authentication and history.

## Documentation and evidence

Help & Guide explains opt-in/service availability, rolling safeguards and expired reminders; obsolete invitation-only email instructions are corrected. Privacy states optional provider delivery can be paused/limited, without new compliance or retention promises. Design System documents saved preference versus deployment availability. Future Push technical material remains preserved; active instructions are hidden. Historical Phase 6.2.B evidence/disabled code and all recovery artifacts remain untouched.

Actual targeted results are recorded below. Accepted notification/reminder/celebration/Desktop/browser and disabled-Push evidence is reused; no further real email, provider usage API, production access, commit, push or deployment.

## Final targeted verification — 28 December 2026

- **12 distinct targeted results PASS**: six rolling/legacy/cutover/restart/offset/cooldown cases; three existing reserve/concurrency/idempotency/ambiguous-provider/outbox regressions; three release-configuration, disabled-channel and expiry cases. The first run passed nine; three new fixtures used a closed pre-restart repository or unsaved preference version. Only those three were corrected and rerun, all passing. Final configuration review additionally confirmed that enabling production notification email with security mode off could bypass the existing conditional budget wrapper. A focused regression reproduced that unsafe combination; startup now rejects it, while security-off staging with notification email disabled remains supported. Only the affected configuration case and backend build/quality checks were repeated.
- Backend declaration build and frontend production build **PASS**. The frontend built once; the backend was rebuilt only after the confirmed production-configuration correction. Changed-scope ESLint and formatting pass. No full suites, browser campaign, real sends or provider usage checks were repeated.
- Preserved evidence: ignored `.artifacts/feature-6-notifications/rolling-budget/{targeted-tests.log,affected-rerun.log,verification-summary.json,outgoing-review.json}`. The real-email consumed journal/receipt are untouched; separate owner inbox confirmation is retained.
- Outgoing working-file review covers both repositories: no private Resend-key match, tracked private artifacts, or credential-pattern finding after identifying the older experiment URI as an explicit password/cluster placeholder. Existing application/experimental changes and branches remain preserved; indexes remain unstaged.
- Sole current acceptance URL: **http://127.0.0.1:4312**, backend **http://127.0.0.1:53154**. The same saved auth-test database/configuration is resumed with memory delivery (PID 2128); application and backend health returned 200. No fixture/account regeneration or production changes.

**Historical pre-publication readiness, 28 December 2026:** implementation and targeted verification complete. Remaining owner actions are release/publication authorization, old-sender exclusion, protected operational recovery precautions, production cutover approval and optional-email activation. No provider reset synchronization or additional real email acceptance is required. Conservative holds, Render Free scheduling delay, external-provider quotas and limited operational recovery remain documented limitations. Web Push stays hidden/disabled; SSE stays suspended indefinitely. No commit, push, PR, deployment or production configuration operation was performed.
