# Feature 4.2 — accepted release preparation

12 December 2026. Phase C and owner manual acceptance are approved. The implementation is accepted locally. Phase D authorizes commits on main, main publication and review PRs targeting production. PR merge, deployment, production configuration/access and automatic deletion remain separately gated.

| Acceptance evidence                                         | Result                        |
| ----------------------------------------------------------- | ----------------------------- |
| Backend focused regression cases                            | PASS, 34 unique cases         |
| Frontend focused cases                                      | PASS, 5                       |
| Isolated browser checks                                     | PASS, 8                       |
| Both builds, backend declarations and changed-scope quality | PASS                          |
| Owner manual acceptance                                     | APPROVED — user validated     |
| Production managed-widget/provider activation               | NOT EXECUTED                  |
| Production cleanup / database access                        | NOT EXECUTED / NOT AUTHORIZED |

Reuse [Phase C evidence](PHASE-C.md); no accepted suite/build/browser campaign is repeated for closure. Only a specific CI failure authorizes its necessary correction and affected local checks. GitHub checks/PRs and the final publication report record the published commit references and actual remote CI outcome, rather than treating local acceptance as CI success.

## Production isolation review

The synthetic widget, Expire/Fail/Complete controls and mock Google route exist only in `test/auth/security.browser.cjs`, which serves a loopback-only test frontend and injects its script there. Angular builds from `src/main.ts` and `public/`; tests and ignored `.artifacts` are not application assets. Backend TypeScript compiles only the authenticated source graph. Docker copies source and compiled output, not test fixtures/recovery artifacts. Render may retain test source in its checkout, but its reviewed `start:prod` entry imports no test harness or mock server. Test credentials are never an application login fallback or seeded production user.

Production validation rejects test-owner/fixture flags, loopback OIDC issuer, memory/Mailpit mail and non-production database identity. Enabled production Turnstile rejects official dummy keys; its normal provider is real Siteverify fetch, with hostname/action/time and local replay checks. No HTTP command replaces that provider. The test harness accepts only a loopback UUID auth-test database with ownership proof; it cannot target the production database. Production and preview Pages proxy isolation are unchanged. Disabled/optional Turnstile are explicit rollout policies, not acceptance controls.

Help & Guide, Privacy, shared Design System and setup/operations instructions are consistent with these modes, explicit email recovery, conditional retention and current authentication flows. No further user-facing change is introduced by closure. Existing mobile error toasts can temporarily overlap the theme pointer target; keyboard operation passed. Real managed-widget rendering/provider activation remains a later operational check.

## Preserved production history and publication

Freshly fetched production baselines: backend `068fb6c227ad1005f9d5c2d7300e725836603aa3`, frontend `0f6ed27a645fdc633bb188f76f88505d216634d5`. Each is the Feature 4 PR merge and has exactly the pre-4.2 main file tree. Both main branches were fast-forwarded to those merge commits before committing this feature; no source conflict/resolution or history rewriting was required. These are fetched Git references, not a new inspection of running services.

Before publication review staged paths/diffs and outgoing commit contents for credentials, private artifacts and unrelated changes using the existing scanner. Keep ignored configs, synthetic login guides, database files, provider keys, recovery evidence and build output out of Git. Publish main only, then create/reuse PRs with base production. Do not merge either PR or change Render/Pages settings. Require final CI success and mergeable PR state in the publication report; report failures honestly. No force push.

## Exact future production configuration

All values below are operator instructions, **not applied settings**. Preserve `NODE_ENV=production`, `APP_RUNTIME_MODE=auth-production`, Render PORT, the Atlas URI/database `phd_quest_auth_production` and AUTH_DATABASE_ID, existing encryption/rate/proxy/provider secrets and sender. Preserve the existing approved `AUTH_REGISTRATION_MODE` (open if currently approved); its emergency shutdown setting is `closed`, not an instruction to change admission now. Keep public origin/allowed origin `https://phd-quest.pages.dev` and Google callback `https://phd-quest.pages.dev/api/auth/google/callback`. Pages production bindings and encrypted proxy secret remain unchanged. Never copy `.env.auth` or synthetic acceptance environment into Render.

1. **Backend first:** explicitly set `AUTH_SECURITY_MODE=off`, `AUTH_TURNSTILE_MODE=off`, `AUTH_PENDING_CLEANUP_MODE=disabled`; no dummy keys. Deploy the reviewed backend only after approval. Startup adds its security-control collection/TTL and cleanup scan index under the existing identity guard; it performs no research conversion/backfill. Preserve compatible authentication while the old frontend remains live.
2. **Matching frontend:** deploy the approved frontend only after backend readiness. No new Pages binding is needed; public mode/site key comes from `/api/auth/protection`. Password login remains independent of widget availability.
3. **Optional challenge:** configure actual `AUTH_TURNSTILE_SITE_KEY` and backend-only `AUTH_TURNSTILE_SECRET_KEY`, keep pre-clearance disabled and hostname `phd-quest.pages.dev`, set `AUTH_TURNSTILE_MODE=optional`. Keep `AUTH_SECURITY_MODE=off` and cleanup disabled. Apply only an approved Render restart/deploy. Verify real action-specific checks before enforcement. Optional mode accepts legacy missing proof; supplied proof is still verified.
4. **Required challenge/enforced budgets:** use the following bundle with actual confirmed offsets. Deploy/restart only after separate approval; allow old tabs to refresh. Required mode rejects identity-less old Google states/protected requests, requiring a fresh attempt. Never replay a mutation to recover.

```dotenv
AUTH_SECURITY_MODE=enforce
AUTH_TURNSTILE_MODE=required
AUTH_TURNSTILE_SITE_KEY=<actual-managed-public-key>
AUTH_TURNSTILE_SECRET_KEY=<actual-backend-secret>
AUTH_TURNSTILE_ATTEMPTS_PER_MINUTE=120
AUTH_REGISTRATION_DAILY_LIMIT=20
AUTH_REGISTRATION_ATTEMPTS_PER_MINUTE=60
AUTH_REGISTRATION_HASH_CONCURRENCY=2
AUTH_EMAIL_DAILY_LIMIT=80
AUTH_EMAIL_AUTH_RESERVED=50
AUTH_EMAIL_NORMAL_DAILY_LIMIT=30
AUTH_EMAIL_MONTHLY_LIMIT=2400
AUTH_EMAIL_NORMAL_MONTHLY_LIMIT=900
AUTH_EMAIL_MONTH_START_DAY=<confirmed-provider-UTC-period-day>
AUTH_EMAIL_USAGE_CONFIRMED=true
AUTH_EMAIL_INITIAL_DAY=<activation-UTC-YYYY-MM-DD>
AUTH_EMAIL_INITIAL_MONTH_START=<current-provider-period-YYYY-MM-DD>
AUTH_EMAIL_INITIAL_DAY_USED=<confirmed-total>
AUTH_EMAIL_INITIAL_DAY_NORMAL=<confirmed-normal>
AUTH_EMAIL_INITIAL_MONTH_USED=<confirmed-total>
AUTH_EMAIL_INITIAL_MONTH_NORMAL=<confirmed-normal>
AUTH_PENDING_CLEANUP_MODE=disabled
AUTH_PENDING_RETENTION_DAYS=7
AUTH_PENDING_CLEANUP_BATCH=5
```

Obtain current Resend team usage and reset boundaries privately, including outside senders/inbound consumption. Use total usage as a conservative normal offset if classification is unknown; never assume zero. All four explicit counts and both period dates must agree. Activate during that tagged UTC period; stale first-activation tags defer safely. Initial offsets seed once, not on every restart; preserve existing control rows thereafter. Confirm a representable provider month boundary before choosing its start day. Keep PAYG disabled. The app cannot measure later outside-team consumption, so retain provider monitoring and headroom.

5. **Cleanup dry-run only:** set `AUTH_PENDING_CLEANUP_MODE=dry-run`, retaining enforced policies, seven days and batch five. Apply an approved restart, observe eligible/skipped/failed counters over a complete bounded scan/cursor-wrap cycle and review the eligible population through separately authorized read-only inspection. Verify accounts and dependencies are unchanged. Hosting sleep can delay scans. Return to disabled if uncertain. **Do not set enabled in this release procedure.**

## Recovery prerequisite and rollback

The owner-accepted current workspace export has limited research recovery coverage. It omits account credentials/Google identities, sessions/tokens/rate limits, social/outbox history and operational security controls. Its integrity/off-host recovery is not independently verified. Historical local/migration artifacts are preserved, not current production snapshots. Full operational backup tooling remains deferred; no new backup or production connection is claimed here.

**Automatic deletion stays disabled, or non-deleting dry-run only after approval.** Deletion activation requires appropriate current recovery coverage for affected accounts/credentials/dependencies and operational controls, protected keys, integrity/isolated-restore evidence, reconciliation of subsequent activity and separate explicit approval. A research-only workspace export is insufficient. Do not infer deletion authorization from release/manual acceptance or the older recovery exception.

Prefer compatible forward fixes. An older backend can reject the new collection/OIDC marker even with flags off. Do not drop collections/indexes, strip metadata, clear budgets/receipts or replay migration to force a downgrade. Closing registration stops new admission, not existing login or every email path. Keep current data and controls; uncertain sends require reconciliation, not blind resend. Account deletions cannot be undone by code rollback.

Remaining execution gates: PR review/merge, backend/frontend deployment, actual managed-widget verification, confirmed usage offsets and enforcement activation, production dry-run, then appropriate recovery coverage before any separately approved deletion. No production operation is part of Phase D publication.
