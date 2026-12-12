# Feature 3.12 — Production deployment and configuration

Feature 4 final local release plan: approved future mode `open`, sender `PhD Quest <notifications@send.phd-quest.com>`, remove `AUTH_BETA_EMAILS` and `AUTH_RESEND_TEST_RECIPIENT`; preserve every other production setting. Not applied. B4/B5 and policies are accepted; outgoing/incoming mail success is owner reported. See [release closure](../feature-4/RELEASE-CLOSURE.md): the owner accepts current research-only export coverage temporarily and defers full operational backup tooling, and repository publication is authorized; PR merge/deployment remain separately gated.

2026-12-02. **Features 3.10, 3.11 and 3.12 are completed and user accepted.** Production at **https://phd-quest.pages.dev** is the authoritative research environment. Pages, Render and the API proxy are deployed; the guarded Atlas transfer committed and passed integrity verification; all eight final manual checks passed by user confirmation, explicitly including Google login and preserved research progress. See [release acceptance](RELEASE-STATUS.md), [verification](VERIFICATION.md) and [operations](OPERATIONS.md). Local 4200/3000 configuration, both local databases, MongoDB volume and all recovery artifacts remain preserved.

## Existing hosting configuration

Pages project **phd-quest** serves **https://phd-quest.pages.dev**. Render service **phd-quest-api** serves **https://phd-quest-api.onrender.com**. Atlas database **phd_quest_auth_production** retains its existing independent identity. Both existing repositories deploy from `production`; development checkouts remain on `main`. Publish reviewed changes through `main` → `production` PRs, preserving accepted merge history. This documentation publication does not merge PRs or redeploy services.

1. **Atlas Free (M0):** preserve the existing cluster/database and separate production credential, scoped to **phd_quest_auth_production**. Retain Render outbound network access and use temporary operator IP rules only for approved maintenance; avoid unrestricted `0.0.0.0/0`. No database recreation, sample data or paid upgrade is part of routine deployment. The one-time local transfer is complete; never replay it as setup. [Render network ranges](https://render.com/docs/outbound-ip-addresses).
2. **Render Free web service:** existing backend repository, branch `production`, native Node **24.22.3**, build **npm ci --include=dev && npm run build**, start **npm run start:prod**, health **/api/health**, automatic deployment off, no previews or disk. `render.yaml` provides these settings; review its service name before applying. Render supplies `PORT` (normally 10000); production binds **0.0.0.0**. Do not set `AUTH_PORT` or use the local launcher. [Render port binding](https://render.com/docs/web-services#port-binding), [Blueprint specification](https://render.com/docs/blueprint-spec).
3. **Cloudflare Pages Free:** existing frontend repository, production branch **production**, framework preset **None**, root repository directory, Node **24.22.3**, command **npm ci --include=dev && npm run build**, output **dist/phd-quest/browser**. Preserve project `phd-quest` and its `wrangler.toml` configuration. Pages discovers `functions/api/`; `_routes.json` limits Functions to `/api` and `/api/*`, while `_redirects` provides SPA routes. Keep Functions quota handling **Fail closed** and preview builds/API access disabled; never bind production secrets to Preview. [Routing](https://developers.cloudflare.com/pages/functions/routing/), [SPA serving](https://developers.cloudflare.com/pages/configuration/serving-pages/).

These are the existing deployment settings, not instructions to reprovision them. Local `npm start` remains the guarded development launcher. Production never reads `infra/.env.auth` and never falls back to a local database.

## Render environment

Preserve existing values privately in hosting settings. Production encryption, rate and gateway secrets are independent of local configuration. **Do not regenerate `AUTH_DATABASE_ID` or encryption keys during redeploys.** Any credential/key rotation is a separately reviewed maintenance task, not a way to resolve a startup mismatch. The values below specify formats, not real credentials.

| Variable                   | Required value                                                                                        |
| -------------------------- | ----------------------------------------------------------------------------------------------------- |
| NODE_ENV                   | production                                                                                            |
| APP_RUNTIME_MODE           | auth-production                                                                                       |
| NODE_VERSION               | 24.22.3                                                                                               |
| PORT                       | Render-managed; normally 10000                                                                        |
| AUTH_MONGODB_URI           | mongodb+srv://USER:ENCODED_PASSWORD@ATLAS_HOST/phd_quest_auth_production?retryWrites=true&w=majority  |
| AUTH_DATABASE_ID           | Existing production UUID v4; retain unchanged                                                         |
| AUTH_PUBLIC_ORIGIN         | https://phd-quest.pages.dev, no trailing slash                                                        |
| AUTH_ALLOWED_ORIGINS       | Same exact single origin                                                                              |
| AUTH_ENCRYPTION_KEY        | Existing independent 64-character lowercase hex secret                                                |
| AUTH_RATE_KEY              | Existing separate 64-character lowercase hex secret                                                   |
| AUTH_PROXY_SECRET          | Existing 64-character lowercase hex secret, shared only with Pages                                    |
| AUTH_EMAIL_PROVIDER        | resend                                                                                                |
| AUTH_EMAIL_FROM            | Verified sender address; see limited test-sender exception below                                      |
| AUTH_RESEND_API_KEY        | Separate production Resend sending key                                                                |
| AUTH_REGISTRATION_MODE     | Explicit closed, allowlist, or open; keep closed/allowlist until open-beta release gates are approved |
| AUTH_BETA_EMAILS           | Unset/empty in closed or open; required exact invited addresses only in allowlist (max 50, unique)    |
| AUTH_GOOGLE_CLIENT_ID      | Production web client ID, if Google sign-in is enabled                                                |
| AUTH_GOOGLE_CLIENT_SECRET  | Matching separate production web client secret                                                        |
| AUTH_GOOGLE_REDIRECT_URI   | https://phd-quest.pages.dev/api/auth/google/callback (also the default)                               |
| AUTH_RESEND_TEST_RECIPIENT | Normally absent; required for the single-recipient test-sender exception                              |

Do not set legacy `MONGODB_URI`/`CORS_ORIGINS`, local `AUTH_PORT`/SMTP settings, `AUTH_TEST_OWNER` or `AUTH_OIDC_TEST_ISSUER`. A production URI must use authenticated Atlas SRV/TLS, the explicit production database, retryable writes and majority concern. Insecure TLS/directConnection/alternative database options are refused. `npm run production:check` validates hosting environment without starting the app or connecting to a database; it requires a prior build.

## Pages Production bindings

| Binding             | Value                                                        |
| ------------------- | ------------------------------------------------------------ |
| PHDQ_DEPLOYMENT_ENV | production                                                   |
| PHDQ_PUBLIC_ORIGIN  | https://phd-quest.pages.dev                                  |
| PHDQ_API_ORIGIN     | https://phd-quest-api.onrender.com, origin only              |
| PHDQ_PROXY_SECRET   | Encrypted secret, byte-identical to Render AUTH_PROXY_SECRET |

These are **Function runtime** bindings, not Angular build substitutions. The three non-secret values live in frontend `wrangler.toml` under `[env.production.vars]`; Preview has an explicit empty binding table. `PHDQ_PROXY_SECRET` remains an encrypted Production dashboard secret. Put no secrets into browser environment files, public assets, Git or logs. Preview API calls fail closed even if a production binding is accidentally inherited, because their hostname cannot equal the exact production origin. API caching must remain disabled in dashboard rules too. The deployed proxy retains `cache: 'no-store'`, `cacheEverything: false` and response no-store headers; do not restore the conflicting `cacheTtl: 0` option.

The proxy forwards the original Origin, session cookies, CSRF/auth headers, If-Match and identity response headers; multiple Set-Cookie headers stay separate. It overwrites the trusted client IP/protocol/host envelope and strips browser-supplied forwarding headers. The backend leaves Express `trust proxy` **false**, accepting the custom client IP only behind a constant-time-checked gateway secret. Direct Render API calls fail except read-only health. HTTP mutation policies and CSRF checks remain active. Redirects are manual, with public-origin rewriting and a Google-only external allowlist; no secret is forwarded to a redirected host.

## Beta and providers

Admission is explicit: `closed` refuses new accounts, `allowlist` admits only the configured invited addresses, and `open` admits new email/password or Google accounts without an email list. Missing/unknown modes fail startup. In open mode, unset `AUTH_BETA_EMAILS` and `AUTH_RESEND_TEST_RECIPIENT`; stale nonempty lists or a test-recipient restriction are rejected. Outside an allowlist, password signup retains its generic eligibility response. Existing accounts can still sign in and explicitly link identities in all modes; no accounts are merged automatically. Email verification, Google authority/collision checks and quotas remain unchanged. Admission controls new registration, not revocation. Open mode is implemented locally but is not activated or approved for production by this document.

**Google:** use a separate OAuth web client. Authorized JavaScript origin: **https://phd-quest.pages.dev**. Authorized redirect URI for login **and identity linking**: **https://phd-quest.pages.dev/api/auth/google/callback**. Never use the Render hostname, preview hostname or localhost callback in this client. Use only existing `openid email profile` scopes. Configure consent/audience for beta testers and verify provider policy/branding requirements before public expansion. Do not remove the existing local OAuth configuration. [Google testing and brand verification](https://developers.google.com/identity/verification/authentication-verification).

**Resend:** verified sender/domain and a separate sending key are required for delivery to other participants. `onboarding@resend.dev` is supported only in `allowlist` mode with exactly one beta address, matching `AUTH_RESEND_TEST_RECIPIENT`; that must be the Resend account owner's address. This is a provider test restriction, not a verification bypass. A free pages.dev website supplies no DNS ownership for verifying an email sender domain. The owner reports successful verification and outgoing delivery for send.phd-quest.com; the approved future sender is PhD Quest <notifications@send.phd-quest.com>. Preserve live settings until separate activation approval. [Resend restrictions](https://resend.com/docs/api-reference/errors#validation-error-6).

Before unrestricted registration, publish an accurate privacy notice and applicable terms/contact details, document collection purposes, provider processing, storage regions, retention/deletion/account recovery and incident handling, complete applicable Google verification/domain checks, verify sender ownership and implement an explicitly reviewed open-registration policy. No legal policy, ownership proof or public-readiness approval is invented here.

Public legal routes are now prepared at **https://phd-quest.pages.dev/privacy** and **https://phd-quest.pages.dev/terms**, with owner-confirmed public contact **support@phd-quest.com**. These drafts and the open-mode source remain unverified/unpublished. See [open-beta requirements](../feature-4/OPEN-BETA.md) for exact settings, abuse gaps and legal/operational owner decisions. Keep existing production configuration unchanged until those gates and consolidated verification are complete.

## Free-tier compatibility and limits

Atlas Free's supported MongoDB 8 replica-set model is compatible with the application's snapshot/majority transactions, TTL indexes, unique/partial indexes and collection/index creation. The app does not require oplog replay, admin writes, server-side JavaScript or disk-spilling aggregation. Startup checks a writable replica set with sessions (`hello`) and pins a separate `_auth_production` marker; a nonempty unmarked, development/test-marked or mismatched database is refused. Only empty infrastructure metadata/collections/indexes are initialized. Research defaults remain an explicit user action. No startup migration/restore/seed path is added.

Live snapshot reads, isolated synthetic transactions and the guarded 160-record real transfer passed on the selected Atlas deployment. This certifies that tested scope, not unlimited capacity or availability. Large workspace restores/imports must still fit Free limits; stop and reassess without weakening atomicity. Free storage is 0.5 GB including indexes, max 500 connections and 100 operations/sec; this app's pool remains five. [Atlas limits](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/), [unsupported commands](https://www.mongodb.com/docs/atlas/unsupported-commands/), [transaction requirements](https://www.mongodb.com/docs/manual/core/transactions-production-consideration/).

Render Free sleeps after 15 minutes of inactivity and may take about a minute to wake. It has ephemeral storage and cannot send SMTP on the usual ports; production uses Resend HTTPS. API requests wait up to 70 seconds at the edge/75 seconds in the browser. Errors explain unavailability; mutations are **never automatically replayed**. After a timeout, inspect current state before explicitly retrying. No artificial keepalive is installed. [Render Free](https://render.com/docs/free).

Pages Functions share the Workers Free quota of 100,000 requests/day; only API routes invoke them. Static assets stay separate. No guaranteed availability or paid backup is promised. Retain independent encrypted recovery exports; the previously accepted local-only recovery exception does not constitute off-host protection. The accepted Docker/Mailpit exception and historical published contact information remain disclosed. [Pages pricing](https://developers.cloudflare.com/pages/functions/pricing/).

## Completed research transfer and recovery

The first attempt failed without committing; its original database exception remains unresolved. A separately approved **new** instrumented attempt using `f86a42b` committed once with majority acknowledgement. Its signed receipt and every imported BSON record passed post-commit verification: 3 users, 4 identities, 2 workspaces and 148 research/history records, 160 transferred records total. Credentials, Google subjects, ownership, historical progress and production identity were preserved; transient auth records and source environment markers were excluded. All prior recovery artifacts and local data were retained. These counts describe the migration baseline, not current production totals.

Eight manual production checks subsequently passed by user confirmation, including Google login and preserved research progress. Production is authoritative; legitimate subsequent activity changes its baseline and may invalidate compensation. **Never replay migration or restore an old local snapshot over production.**

See [operations](OPERATIONS.md) for deployment, backups, recovery and development policy; [transfer reference](RESEARCH-TRANSFER.md) for guarded tools; [diagnostic history](ATLAS-TRANSFER-DIAGNOSIS.md) and [dependency remediation](DEPENDENCY-SECURITY.md) for limitations. Private receipts, manifests, encryption keys and raw evidence remain ignored and must never be published.

## Verification and publication

See [verification](VERIFICATION.md) for accepted build/test evidence, live migration verification and manual acceptance. Closure publishes `main` and review PRs to `production` in both existing repositories; it does not merge those PRs or trigger an additional deployment. Public/unrestricted registration, paid resources and broader provider/privacy readiness remain deferred.

## Feature 4.2 preparation (12 December 2026)

Registration security and owner manual acceptance are approved for main publication and production PR review; [Phase C](../feature-4.2/PHASE-C.md) records focused local verification. Follow [the exact release configuration and staged rollout](../feature-4.2/RELEASE.md) before any separately approved deployment/activation. Backend modes off first, compatible frontend next, then verified Turnstile keys and confirmed provider usage offsets. Cleanup stays disabled; non-deleting dry-run needs approval, and deletion additionally needs appropriate recovery coverage. No production change is authorized by this document.
