# Feature 6 - closed on owner acceptance

**29 December 2026:** the owner confirms production deployment and feasible non-destructive production smoke acceptance. Local functional/manual acceptance remains the primary evidence for scenarios requiring synthetic research activity. Feature 6 is closed on that acceptance; no known functional release blocker is reported.

## Release revisions and publication

| Repository | Accepted main source                       | Production release revision                | PR                                                                |
| ---------- | ------------------------------------------ | ------------------------------------------ | ----------------------------------------------------------------- |
| Backend    | `0663ed22286006cd3031bea3457f66db28ab3ad9` | `d8952ca8a7febd01a6607eaa4dc2b538adf76b70` | [#7](https://github.com/ouahlineomaima/phd-quest-backend/pull/7)  |
| Frontend   | `d137e2b3efe06d27d609051d0ede3d67e750f010` | `143001c84eb4f93876c30167dcbb32992a8aede1` | [#9](https://github.com/ouahlineomaima/phd-quest-frontend/pull/9) |

Production Git refs/merge ancestry were read and verified. Both contain the accepted source, with no application-tree differences. Backend PR merged at 2026-12-29T01:51:20Z; frontend PR merged at 01:57:12Z. Required push/PR CI passed on both accepted main heads. Hosted deployment is **owner-confirmed**; final Render/Pages deployment IDs and the exact provider-reported live hashes were not supplied or independently queried. The table records verified release revisions, not independent provider attestation.

Previous release references: backend `03fceb1e6b1464d8b6c4325915fbaeceed1bd1d1`, frontend `77da9be34bc857bbf917b13a4710267a09016d1d`. These are historical references, not permission to downgrade an email sender after rolling initialization.

## Evidence and actual production coverage

| Evidence                                                                                                                                    | Status and limit                                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Production deployment and feasible non-destructive smoke                                                                                    | Owner-confirmed PASS. No individual endpoint/check result breakdown was provided; do not infer additional production tests from this summary.               |
| State-changing research scenarios, readiness transitions, milestones, reminders, preferences, sounds/Desktop and cross-tab/account behavior | Accepted local synthetic functional/manual/browser evidence; not repeated against real production research.                                                 |
| Rolling budgets, conservative migration, reserves/concurrency, restart/idempotency, quota/ambiguity and disabled delivery                   | 12 targeted local results PASS; production counter/marker contents were not inspected.                                                                      |
| Real notification email                                                                                                                     | Previously received and owner-accepted through the isolated controlled adapter attempt; not a new production delivery test. No repeat send.                 |
| Builds/quality and publication CI                                                                                                           | Accepted builds and scoped quality reused. CI corrections changed Markdown formatting and test setup/imports only; application/security behavior unchanged. |

No production research mutation, destructive test, forced budget initialization, extra send, deployment or new test campaign was performed for closure. Production isolation and exactly-once claims rely on the accepted local regression evidence, not newly exercised production mutations. Read/unread changes and preference saves are state changes and were not repeated merely to close this release.

## Rolling cutover and automatic email: recorded status

The approved policy retains UTC daily caps, authentication reserves, atomic reservations, durable receipts/idempotency, conservative legacy usage/offset carry and provider cooldowns. Continuing operation needs no provider reset timestamp synchronization.

- Initial staging flags were explicitly owner-confirmed: notification email, rolling migration approval, Push and realtime false; cleanup disabled; other settings/caps/offsets/secrets preserved. Render service: `srv-dc7ujvmq1p3s73eoe06g`; auto-deploy was off at handoff.
- Owner authorized backend-first release and eventual activation. The instructed final update sets `AUTH_EMAIL_ROLLING_MIGRATION_APPROVED=true` and `NOTIFICATIONS_EMAIL_ENABLED=true` together after old-sender exclusion. The guard must initialize the rolling policy before a provider send.
- **Final live flag values, persisted `email-rolling-control` marker and old-instance shutdown evidence were not separately supplied.** Production cutover completion and automatic-email activation therefore remain **not independently verified / not separately confirmed in this record**. Do not label either as observed successful. Optional email may safely remain paused; no forced send or database query is required for closure. Recording a later owner configuration confirmation is an evidence completion, not a request for more acceptance tests.

No known failed cutover or email delivery is reported. Missing operational attestations are documented evidence limits; local acceptance is not promoted to production verification. The [release readiness procedure](RELEASE-READINESS.md) remains the operational reference if those settings are reviewed later.

## Recovery and accepted limitations

The owner provided a full-coverage `mongodump` gzip archive dated **2026-12-29T01:41:27.406+0000**. Gzip integrity passed and SHA-256/size/location are retained in the ignored local production-backup record. Full collection coverage is owner-confirmed; no isolated restore, decryption or off-host recovery was verified. Compression is not encryption. The attempted archive-permission restriction failed; permissions/content were unchanged, and the owner explicitly instructed no restriction. No further permission changes were made.

This supersedes the earlier absence of a current full database archive, but does not establish an automated, encrypted, restore-tested operational backup service. That tooling remains deferred. Preserve the archive, credentials/database identity, email counters/offsets, security controls, receipts, outbox and all historical recovery artifacts. Never reset controls or restore selected operational records to regain capacity.

After rolling initialization, keep a compatible backend during frontend rollback; prefer a compatible forward fix to an unsafe old sender. Render Free sleep/cold starts can delay reminders/delivery. External delivery is not guaranteed exactly once; application budgets do not guarantee provider quota availability. Conservative carry can defer mail for 32 days, or longer where coarse retained daily attribution requires it.

## Deferred work and documentation

Web Push remains hidden and disabled; dormant implementation and technical activation material are retained. No VAPID activation or delivery acceptance is claimed. SSE investigation is suspended indefinitely; its foundation stays disabled. Direct SSE remains **UNVERIFIED**, distinct from the measured proxied-cancellation failure. Preserve experimental branches, harnesses, consumed journals, fingerprints and historical evidence; no new experiment is authorized. Automatic cleanup/deletion remains disabled under the release policy.

Help & Guide, Privacy and Design System were already updated for released channels, service availability, reminders and limits. **Closure Help & Guide impact: assessed; no additional user-facing change is needed**, because this step records acceptance/evidence only. This record, release readiness status and frontend release/backlog status are updated locally. No additional commit, push, deployment or production configuration change accompanies this documentation step.

## Publication CI corrections retained

Initial backend CI formatting failures affected eleven historical Markdown files; only formatting changed, with recorded SHA-256 values preserved. Five frontend auth-interceptor fixtures lacked `PresentationContext`; supplying the real provider made all five affected cases pass. Two backend unit files imported `dist-auth` instead of the standard CI `dist`; matching the normal build output made all nine affected cases pass. Final required CI was green before the owner merges. No assertion, branch protection or security check was weakened.
