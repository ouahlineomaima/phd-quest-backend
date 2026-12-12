# Feature 4.2 — Phase C verification

12 December 2026. Local verification only; changes remain uncommitted on main. No publication, production request, live email, production setting change or real-data cleanup. Prior Feature 4/4.1 evidence is reused; no full regression campaign was run.

Subsequent Phase D: the owner approved these results and manual acceptance. [Release preparation](RELEASE.md) records publication authorization and the separate production/deletion gates; this does not change the historical Phase C scope.

| Check                                                         | Result                                                                                |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Authenticated backend compilation with declaration generation | PASS after the corrections below                                                      |
| Angular production build                                      | PASS, one build; later type-only import/lint-scope edits do not change runtime output |
| Backend focused unit/auth/production-policy cases             | PASS, 11 unique cases                                                                 |
| Backend mocked provider cases                                 | PASS, 11                                                                              |
| Backend directly affected social email/branding cases         | PASS, 2                                                                               |
| Owned-database security integration cases                     | PASS, 10; successful cases retained, only failed/new cases rerun                      |
| Frontend security/configuration/widget/form cases             | PASS, 5                                                                               |
| Changed-scope ESLint and Prettier                             | PASS; includes new widget scope and focused browser case                              |
| Synthetic browser and retained acceptance runtime             | PASS, 8 checks; running on 4302/3102                                                  |
| Production provider activation / real cleanup                 | NOT EXECUTED / NOT AUTHORIZED                                                         |

Backend unique regression total: **34**. Counts exclude reruns; parent tests are not added again. No claim that the complete CI/default suite ran. Source quality checks use the same ESLint/Prettier configuration as CI, restricted to changed files. Declaration compilation checks the authenticated dependency graph, including exported inferred types.

## Corrections and evidence

- Corrected cleanup scan typing to preserve both ObjectId and legacy string references; added explicit identity projection types. No dependency protection was removed.
- Added exactly `auth_security_controls` to the research persistence catalog allowlist. Startup had refused this newly approved collection before any integration scenario could run. Unknown collections remain refused; restart and staged compatibility now pass.
- Turnstile environment keys now reject non-string configuration explicitly rather than coercing objects. Added invalid-object cases.
- Included the new shared widget in frontend quality scope and made its ElementRef import type-only. Checks were not weakened or disabled.
- Cleanup test initially assumed enabling after a complete dry-run would rewind its durable cursor immediately. It now respects the bounded wrap/next-cycle behavior, verifies disabled mode makes no operational writes, and confirms dry-run leaves users unchanged. Application cleanup behavior was retained.
- Browser setup corrected current resend labeling, `/app/friends`, menuitem semantics and asynchronous expiry rendering. Existing error-toast overlap/expiry can race pointer interactions on small screens; keyboard theme activation is covered instead of redesigning unrelated notifications.

Prepared cases cover local concurrent replay rejection, hostname/action/expiry/provider failures, direct endpoint bypass attempts, password/Google daily caps and collisions, existing login/linking at capacity, abort/UTC rollover/restart, hash pressure, priority/day/month email ceilings, usage offsets, idempotency/ambiguous sends/429 recovery, in-app/outbox independence and guarded pending cleanup/verification races. Off/optional modes accept legacy payloads; required mode fails closed.

All writes use newly reserved UUID databases under the existing auth-test owner-marker harness and loopback replica set. Failed/finished disposable cases clean only their owned namespaces. Existing research databases, UX/social/hotfix fixtures, ignored configuration and recovery materials are not test targets. Providers are memory mail, fake Siteverify and the existing signed local OIDC server. No production credential is loaded.

## Acceptance runtime and repeatability

App: `http://localhost:4302`. Health: `http://localhost:3102/api/health`. Dedicated ports preserve the existing 4200/3000 and hotfix environments. Private synthetic login/evidence lives under ignored, restricted `.artifacts/security-acceptance/`; use the exact guide path in the completion report. Tokens/keys are not published in this document.

Completed guide: `.artifacts/security-acceptance/ACCEPTANCE-7b6413d1.private.md`. Eight checks cover signup, recovery, resend, unchallenged login/research/social reads, challenged Google exchange, email-capacity feedback, expiry/failure/admission feedback and dark/light 1366px/390px layout with keyboard theme activation and no page errors. Interrupted setup attempts were corrected as described above; no failed scenario is counted as passing without completion. Real provider rendering and production cleanup were not exercised.

The focused browser case reuses `test/auth/helpers.cjs`, `mock-oidc.cjs` and the existing browser launcher. It serves the existing production build and injects a local managed-widget mock only in that test server. Mock Google authorization still exercises real local state/PKCE/JWT validation. No production hosting/proxy code is replaced. The manual runtime uses a real clock after verification, required challenges, enforced budgets, disabled cleanup and memory email. Expire/Fail/Complete controls are clearly synthetic.

Future repeat command, only when approved and ports free: set `AUTH_TEST_MONGODB_URI` to the loopback `phd_quest_auth_test` replica-set seed, then run `node test/auth/security.browser.cjs --acceptance` with Node 24. It creates a fresh owned namespace, never resets an existing database. Stop only the PID in that run's private guide. Retained runtime shutdown closes services without dropping its synthetic database; generated local environment/owner data remains protected in its private runtime artifact. Existing application processes and recovery artifacts are untouched.

Manual checklist: password login without completing Google challenge; signup/recovery/resend with action-specific proof; Expire/Fail then explicit retry; mock Google login; dark/light and narrow layout; dashboard and Friends. Do not use real addresses, credentials or personal backups. Automatic quota/concurrency/cleanup evidence above does not require manually generating twenty accounts or waiting seven days.

## Production gate and Help & Guide impact

Exact variables and proposed values: [security configuration table](REGISTRATION-SECURITY.md#exact-configuration-proposal). None were applied. Backend first with policies off/cleanup disabled; matching frontend next; actual managed keys and optional mode; verified usage offsets plus separately approved required/enforced activation; cleanup dry-run before any deletion approval. Keep pre-clearance disabled and the existing origin/Google/proxy/database identity unchanged.

For offsets, obtain actual Resend team usage and period start privately, including outside/inbound consumption. Set `AUTH_EMAIL_INITIAL_DAY`, `AUTH_EMAIL_INITIAL_MONTH_START` and all four explicit DAY/MONTH USED/NORMAL values, then `AUTH_EMAIL_USAGE_CONFIRMED=true`. Use total as conservative normal usage if classification is unknown. Activate during the tagged UTC period; stale first-activation tags defer delivery. Never assume zero or clear existing durable rows. Confirm the provider-month boundary before choosing `AUTH_EMAIL_MONTH_START_DAY`.

Dry-run procedure: after separate deployment authorization set `AUTH_PENDING_CLEANUP_MODE=dry-run`, retain seven days/batch five, apply the approved restart and observe `cleanup_eligible`, `cleanup_skipped`, `cleanup_failed` logs/counters over a bounded scan cycle. With writer safeguards intact, inspect the eligible population using separately authorized read-only operations and confirm users/dependencies remain unchanged. Worker sleep and cursor wrap can delay a full cycle. Keep dry-run or return to disabled until explicit deletion approval; `enabled` requires enforced policy mode. Do not fast-forward clocks or age real users.

Help, Privacy and Design System impact were implemented in Phase B and remain accurate. Verification corrections do not introduce another user workflow. Operational docs now distinguish local evidence from production activation. Existing limited/local-only recovery exceptions remain; no full operational recovery evidence is claimed.

Remaining gates: owner manual acceptance, real widget/hostname and provider usage configuration, production cleanup dry-run review, commit/publication/deployment/activation authorization. Old backends may reject the additive operational collection/OIDC marker; prefer a compatible forward fix and never delete counters/receipts to force downgrade.
