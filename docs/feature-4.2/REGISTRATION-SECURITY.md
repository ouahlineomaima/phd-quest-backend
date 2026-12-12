# Feature 4.2 — Registration Security & Abuse Protection

12 December 2026. Source implementation on main, **uncommitted**. Phase C authorizes focused local verification and an isolated synthetic runtime; see [actual evidence](PHASE-C.md). Production access/activation/publication remain prohibited. Feature 4 acceptance is historical evidence, not a substitute for these checks.

## Implementation and boundaries

Phase C and owner manual acceptance are now approved. Follow [Phase D release preparation](RELEASE.md) for publication scope, exact staged settings and the recovery prerequisite before any deletion. Production remains unchanged by preparation/publication.

- Managed Turnstile protects registration, password recovery, verification resend and unauthenticated Google initiation. Password login, sessions and recent-credential Google linking remain unchallenged. `GET /api/auth/protection` returns only mode/public site key under the existing flow abuse bucket. Existing origin, flow CSRF, scoped limits and proxy safeguards still apply.
- Siteverify checks success, exact public-origin hostname, action and issue time (300 seconds, 30 seconds future skew). A unique HMAC token claim prevents concurrent replay before provider replay detection converges. Tokens are not logged/persisted in plaintext. Verification failure needs a fresh challenge; no mutation replay. OAuth state, nonce, PKCE, browser binding and collisions remain protected. Required-mode login callbacks also need a server-recorded challenge marker in their OIDC state.
- Password and Google creation share a UTC-day admission row. Its increment commits with account/identity creation; aborts do not count. Existing Google/password login and linking consume no admission. Password registration has shared pre-hash minute protection and a bounded hash semaphore alongside existing per-IP/email limits. A dead process's hash lease expires after 120 seconds; this overload control is separate from account admission receipts.
- Every email uses the existing `EMAIL_DELIVERY` injection point: authentication priority for direct security mail, normal for social outbox. Daily/monthly reservations commit before provider calls. Normal ceilings protect the daily authentication reserve; authentication may consume unused normal capacity.
- Hashed idempotency receipts include payload digests. Sent receipts return cached success. Live send leases defer duplicates; expired/ambiguous sends stay charged and cannot be automatically resent. Only confirmed HTTP 429 non-acceptance can retry, with a shared cooldown and conservative cross-period accounting. Five fixed-second slots bound adjacent-second bursts to ten calls. Provider calls remain outside database transactions.
- Social quota/rate deferrals retain pending outbox entries, restore attempt budgets and schedule recovery. In-app notifications remain independent. Auth sends are not queued: uniform availability checks precede address lookup, old links survive preflight rejection and users explicitly request fresh links later. Races/provider failures can still follow preflight; generic responses do not promise delivery.
- Cleanup uses the existing worker, a shared five-minute lease, rotating cursor and bounded batch. Disabled does nothing; dry-run changes only operational leases/counters. Enabled revalidates/fences each user transactionally. Only old never-verified, credential-version-zero users with known identities and no workspace, membership, session, research or social dependency qualify. Only their eligible verification/reset tokens, identities and pending user are deleted. Unknown dependencies are retained. No user TTL or research deletion.

## Exact configuration proposal

Values below are **not applied configuration**. Stage with modes off and cleanup disabled. Existing registration modes remain independent.

| Variable                                | Proposed enforcement value / meaning                                                          |
| --------------------------------------- | --------------------------------------------------------------------------------------------- |
| `AUTH_SECURITY_MODE`                    | `enforce`; staged default `off`                                                               |
| `AUTH_TURNSTILE_MODE`                   | `required`; staged `off` then `optional`                                                      |
| `AUTH_TURNSTILE_SITE_KEY`               | Existing managed widget public key                                                            |
| `AUTH_TURNSTILE_SECRET_KEY`             | Existing widget secret, backend only                                                          |
| `AUTH_TURNSTILE_ATTEMPTS_PER_MINUTE`    | `120`, shared provider-attempt ceiling                                                        |
| `AUTH_REGISTRATION_DAILY_LIMIT`         | `20`, committed accounts per UTC day                                                          |
| `AUTH_REGISTRATION_ATTEMPTS_PER_MINUTE` | `60`, global pre-hash attempts                                                                |
| `AUTH_REGISTRATION_HASH_CONCURRENCY`    | `2`, shared slots, allowed 1–8                                                                |
| `AUTH_EMAIL_DAILY_LIMIT`                | `80`                                                                                          |
| `AUTH_EMAIL_AUTH_RESERVED`              | `50`                                                                                          |
| `AUTH_EMAIL_NORMAL_DAILY_LIMIT`         | `30`                                                                                          |
| `AUTH_EMAIL_MONTHLY_LIMIT`              | `2400`                                                                                        |
| `AUTH_EMAIL_NORMAL_MONTHLY_LIMIT`       | `900`                                                                                         |
| `AUTH_EMAIL_MONTH_START_DAY`            | `1` only if provider period confirmed; otherwise actual UTC day, 1–31 clamped in short months |
| `AUTH_EMAIL_USAGE_CONFIRMED`            | `true`, only after actual initial usage is confirmed                                          |
| `AUTH_EMAIL_INITIAL_DAY`                | Activation date `YYYY-MM-DD`, UTC                                                             |
| `AUTH_EMAIL_INITIAL_MONTH_START`        | Current configured provider-month start `YYYY-MM-DD`                                          |
| `AUTH_EMAIL_INITIAL_DAY_USED`           | Confirmed total already consumed today, explicit numeric value including zero                 |
| `AUTH_EMAIL_INITIAL_DAY_NORMAL`         | Confirmed normal usage today; conservatively use total if unknown                             |
| `AUTH_EMAIL_INITIAL_MONTH_USED`         | Confirmed total consumed this provider period                                                 |
| `AUTH_EMAIL_INITIAL_MONTH_NORMAL`       | Confirmed normal usage this period; conservatively use total if unknown                       |
| `AUTH_PENDING_CLEANUP_MODE`             | Initially `disabled`, then reviewed `dry-run`; `enabled` separately approved                  |
| `AUTH_PENDING_RETENTION_DAYS`           | `7` minimum                                                                                   |
| `AUTH_PENDING_CLEANUP_BATCH`            | `5`, maximum 20                                                                               |

Preserve all existing origin/database/Google/proxy/encryption/rate keys and the approved sender. Public origin/expected hostname remains `https://phd-quest.pages.dev`. No Pages binding/proxy change is needed. Widget keys live on Render, public key fetched by the UI. Keep pre-clearance disabled. Production rejects official dummy keys; local/test enabled challenges require official dummy keys or mocked Siteverify. Never copy production keys into fixtures.

Initial usage offsets seed period rows once, not on restart. Production enforcement requires explicit confirmed offsets. First activation with stale period tags defers safely; refresh proposed configuration rather than assuming zero. After baseline activation commits, new days/months reset without reconfiguration. Ambiguous sends deliberately overestimate accepted messages. Confirm actual Resend team reset boundaries and external sender/inbound usage: this app cannot measure other consumption. Keep PAYG disabled. An unrepresentable provider period is an activation blocker, not permission to guess.

## Persistence and monitoring

On the first admission-row initialization each UTC day, a server-side count of existing users created in that day seeds the baseline, so mid-day activation does not grant another twenty slots. Subsequent enforcement uses the durable counter, never resets it from the user count and never refunds deleted accounts. Do not activate with mixed older/unprotected application writers; close admission during the configuration switch if needed. This one-time count returns no account records and requires no historical backfill.

One additive operational collection, `auth_security_controls`, uses unique `_id` keys for budgets, replay claims, receipts, hash slots, cooldowns, cleanup cursor and counters. Additive TTL index `auth_security_expiry` covers only `expiresAt`; stable controls have no expiry. Additive user index `auth_pending_cleanup` covers status, emailVerifiedAt, createdAt, _id. No backfill, destructive conversion or current database operation occurred. Reviewed startup creates these under existing identity/catalog safeguards; the deployment role needs existing approved DDL permissions.

Daily counters cover registration attempts/admissions/rejections, challenge outcomes, email reservations/sends/failures/deferrals and cleanup outcomes. Budget rows contain total/normal period consumption. Structured logs contain event/date only, no PII, secrets, tokens or provider bodies. Transactional counters commit with admissions/reservations; logs do not claim aborted work committed. Metrics/budgets expire 90 days after period end, replay claims after ten minutes, send receipts after 35 days and short pacing/attempt rows after two days. Fixed-key lease/cooldown controls remain bounded. No admin panel/infrastructure is added.

## Focused verification

Backend: `test/auth/security.unit.test.cjs`, `test/auth/security.integration.cjs`. Frontend: `test/auth/security-challenge.test.cjs`. Use existing owned UUID auth-test databases, fake Siteverify and memory mail. Integration requires the explicit loopback `AUTH_TEST_MONGODB_URI` seed and refuses real databases/live mail. Never run against UX demo or research databases.

Coverage: strict configuration/test keys, challenge replay/hostname/action/time failures, shared committed admission/abort/restart/rollover, hash pressure, existing login at capacity, concurrent priority/day/month email ceilings, offsets/idempotency/ambiguous failures/429 recovery, retained outbox and cleanup dry-run/dependencies/verification races. Frontend cases cover config single-flight/fail-closed compatibility, stale callbacks, expiry/reset and password-login exemption. [Phase C](PHASE-C.md) records actual affected-build, quality, regression and browser results; production behavior is not claimed from mocks.

For future approved verification: compile backend once (include declaration generation when relevant), then use `npm run test:security:unit` and `npm run test:security:integration`. The latter needs the existing explicit loopback synthetic seed `AUTH_TEST_MONGODB_URI` (database `phd_quest_auth_test`); the harness owns generated namespaces. Frontend uses `npm run test:security`. Live official dummy widgets can return the same dummy response repeatedly; use unique mocked challenge responses/Siteverify for repeated synthetic scenarios rather than relaxing the replay guard.

## Rollout and downgrade restrictions

1. Review/verify then separately approve publication. Preserve all recovery artifacts and existing accepted research-only/local-only exceptions. Workspace exports do not back up accounts or operational controls.
2. Backend first with modes off and cleanup disabled. Old frontend remains compatible with optional DTO fields. Additive catalog/index initialization still occurs. Verify new endpoint and existing authenticated access under separate authorization.
3. Deploy matching frontend, configure actual keys and enable optional challenges. Only older-backend 404 falls back to off; network/server/config failures block protected actions. Password login stays available.
4. After approval, activate required challenges and enforced budgets with current verified offsets. Old tabs/config caches (five minutes) need refresh; old requests/in-flight Google states without proof must restart. No bypass. Existing sessions remain valid.
5. Enable cleanup dry-run, review eligible populations/retentions/counters, then separately approve deletion. Worker sleep/restart recovery is eventual; deletion is not guaranteed precisely at seven days.

Prefer compatible forward fixes. Old backends may refuse the new collection/OIDC marker even with flags off. Do not delete controls, strip state, clear receipts or reset usage to force downgrade. New pending-account deletions cannot be undone by code rollback. Full operational recovery remains separately scoped; restoration requires explicit approval and reconciliation of subsequent activity.

## Help & Guide impact / remaining gates

Help and Privacy explain security checks, explicit fresh-link recovery and conditional seven-day pending cleanup. Terms and research workflows are unchanged. Design System documents the widget. No existing account/research/backup/recovery artifact was changed. Previous acceptance processes were preserved; Phase C uses a separate matching synthetic runtime.

Outstanding: manual acceptance, actual managed keys/hostname configuration, provider boundary/initial usage confirmation, cleanup dry-run review and commit/publication/deployment/activation approvals. Historical Feature 4/domain/mail evidence is not production activation evidence for this implementation.

Emergency control: set AUTH_REGISTRATION_MODE=closed and unset AUTH_BETA_EMAILS; apply the environment change through the normal separately approved restart/redeployment. This blocks new password and Google identities, while existing-account authentication continues. It does not revoke existing sessions or disable password recovery, verification or social email. There is no instantaneous live configuration reload or universal email kill switch. Keep verified sender configuration and all keys unchanged.

Never clear durable budgets or replay uncertain sends to recover capacity. Existing scoped limits, verification, isolation and collision checks remain mandatory.
