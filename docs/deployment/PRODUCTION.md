# Feature 3.12 — Initial restricted beta preparation

2026-12-02. **Features 3.10 and 3.11 are completed; Feature 3.12 production preparation is accepted.** The user now authorizes publishing the accepted canonical `main` branches and creating/publishing matching `production` branches. This is Git synchronization only: cloud provisioning, deployment and account/research transfer remain unauthorized. Local UI/API remain 4200/3000; both local databases, MongoDB volume, ignored provider configuration and recovery artifacts stay untouched.

## Hosting setup after separate deployment authorization

Proposed names are **phd-quest** for Pages, **phd-quest-api** for Render and **phd_quest_auth_production** for the Atlas database. Configuration matches these names. The resulting proposed URLs are **https://phd-quest.pages.dev** and **https://phd-quest-api.onrender.com**; availability and ownership remain unverified because no resources are provisioned. Stop for review if a name is unavailable rather than silently accepting a different hostname. Git publication is authorized; create `production` from the accepted `main` HEAD in each existing repository and leave local checkouts on `main`. Never force-push or rewrite accepted history.

1. **Atlas Free (M0):** create a separate cluster near the Render region, without sample data. Create a strong, separate database credential with `readWrite` on **phd_quest_auth_production** only. Allow the Render service's outbound CIDRs (Dashboard → service → Connect → Outbound), not unrestricted `0.0.0.0/0`. Do not enable paid backups/upgrades. Existing local databases are not Atlas sources during initial deployment. [Render network ranges](https://render.com/docs/outbound-ip-addresses).
2. **Render Free web service:** existing backend repository, branch `production`, native Node **24.22.3**, build **npm ci --include=dev && npm run build**, start **npm run start:prod**, health **/api/health**, automatic deployment off, no previews or disk. `render.yaml` provides these settings; review its service name before applying. Render supplies `PORT` (normally 10000); production binds **0.0.0.0**. Do not set `AUTH_PORT` or use the local launcher. [Render port binding](https://render.com/docs/web-services#port-binding), [Blueprint specification](https://render.com/docs/blueprint-spec).
3. **Cloudflare Pages Free:** existing frontend repository, production branch **production**, framework preset **None**, root repository directory, Node **24.22.3**, command **npm ci --include=dev && npm run build**, output **dist/phd-quest/browser**. Match `wrangler.toml`'s name to the selected project before provisioning. Pages discovers `functions/api/`; `_routes.json` limits Functions to `/api` and `/api/*`, while `_redirects` provides SPA routes. Set Functions quota handling to **Fail closed** (Settings → Runtime). Disable preview builds; never bind production secrets to Preview. [Routing](https://developers.cloudflare.com/pages/functions/routing/), [SPA serving](https://developers.cloudflare.com/pages/configuration/serving-pages/).

All hosting/project settings and real endpoints remain pending until provisioning is approved. Local `npm start` remains the guarded development launcher. Production never reads `infra/.env.auth` and never falls back to a local database.

## Render environment

Enter values privately in hosting settings. Generate three independent 32-byte cryptographic random hex secrets; do not reuse local encryption/rate/provider secrets. Generate and retain a UUID v4 for the production database identity. Keep this identity stable across redeploys. No secret generation or transfer was done by this preparation.

| Variable                   | Required value                                                                                              |
| -------------------------- | ----------------------------------------------------------------------------------------------------------- |
| NODE_ENV                   | production                                                                                                  |
| APP_RUNTIME_MODE           | auth-production                                                                                             |
| NODE_VERSION               | 24.22.3                                                                                                     |
| PORT                       | Render-managed; normally 10000                                                                              |
| AUTH_MONGODB_URI           | mongodb+srv://USER:ENCODED_PASSWORD@ATLAS_HOST/phd_quest_auth_production?retryWrites=true&w=majority        |
| AUTH_DATABASE_ID           | New UUID v4, stable for this production database                                                            |
| AUTH_PUBLIC_ORIGIN         | https://phd-quest.pages.dev, no trailing slash                                                              |
| AUTH_ALLOWED_ORIGINS       | Same exact single origin                                                                                    |
| AUTH_ENCRYPTION_KEY        | New independent 64-character lowercase hex secret                                                           |
| AUTH_RATE_KEY              | Different new 64-character lowercase hex secret                                                             |
| AUTH_PROXY_SECRET          | Third new 64-character lowercase hex secret, shared only with Pages                                         |
| AUTH_EMAIL_PROVIDER        | resend                                                                                                      |
| AUTH_EMAIL_FROM            | Verified sender address; see limited test-sender exception below                                            |
| AUTH_RESEND_API_KEY        | Separate production Resend sending key                                                                      |
| AUTH_REGISTRATION_MODE     | closed initially, or allowlist after selecting beta participants                                            |
| AUTH_BETA_EMAILS           | Empty when closed; comma-separated exact invited addresses when allowlist (max 50, no duplicates/wildcards) |
| AUTH_GOOGLE_CLIENT_ID      | Production web client ID, if Google sign-in is enabled                                                      |
| AUTH_GOOGLE_CLIENT_SECRET  | Matching separate production web client secret                                                              |
| AUTH_GOOGLE_REDIRECT_URI   | https://phd-quest.pages.dev/api/auth/google/callback (also the default)                                     |
| AUTH_RESEND_TEST_RECIPIENT | Normally absent; required for the single-recipient test-sender exception                                    |

Do not set legacy `MONGODB_URI`/`CORS_ORIGINS`, local `AUTH_PORT`/SMTP settings, `AUTH_TEST_OWNER` or `AUTH_OIDC_TEST_ISSUER`. A production URI must use authenticated Atlas SRV/TLS, the explicit production database, retryable writes and majority concern. Insecure TLS/directConnection/alternative database options are refused. `npm run production:check` validates hosting environment without starting the app or connecting to a database; it requires a prior build.

## Pages Production bindings

| Binding             | Value                                                        |
| ------------------- | ------------------------------------------------------------ |
| PHDQ_DEPLOYMENT_ENV | production                                                   |
| PHDQ_PUBLIC_ORIGIN  | https://phd-quest.pages.dev                                  |
| PHDQ_API_ORIGIN     | https://phd-quest-api.onrender.com, origin only              |
| PHDQ_PROXY_SECRET   | Encrypted secret, byte-identical to Render AUTH_PROXY_SECRET |

These are **Function runtime** bindings, not Angular build substitutions. Put no secrets into browser environment files, public assets, Git or logs. Actual origins are intentionally not supplied in the committed Wrangler file. Preview API calls fail closed even if a production binding is accidentally inherited, because their hostname cannot equal the exact production origin. API caching must remain disabled in any dashboard rules too.

The proxy forwards the original Origin, session cookies, CSRF/auth headers, If-Match and identity response headers; multiple Set-Cookie headers stay separate. It overwrites the trusted client IP/protocol/host envelope and strips browser-supplied forwarding headers. The backend leaves Express `trust proxy` **false**, accepting the custom client IP only behind a constant-time-checked gateway secret. Direct Render API calls fail except read-only health. HTTP mutation policies and CSRF checks remain active. Redirects are manual, with public-origin rewriting and a Google-only external allowlist; no secret is forwarded to a redirected host.

## Beta and providers

Email signup outside the beta allowlist returns the same generic eligibility response and creates no account. Google may create a new account only for an invited email. Existing accounts can still sign in and explicitly link identities; no accounts are merged automatically. Email verification and existing Google authority rules remain unchanged. Changing the beta list controls **new registration**, not revocation of existing accounts. Public/unrestricted registration is deliberately unsupported by this production configuration.

**Google:** use a separate OAuth web client. Authorized JavaScript origin: **https://phd-quest.pages.dev**. Authorized redirect URI for login **and identity linking**: **https://phd-quest.pages.dev/api/auth/google/callback**. Never use the Render hostname, preview hostname or localhost callback in this client. Use only existing `openid email profile` scopes. Configure consent/audience for beta testers and verify provider policy/branding requirements before public expansion. Do not remove the existing local OAuth configuration. [Google testing and brand verification](https://developers.google.com/identity/verification/authentication-verification).

**Resend:** verified sender/domain and a separate sending key are required for delivery to other participants. `onboarding@resend.dev` is supported only in `allowlist` mode with exactly one beta address, matching `AUTH_RESEND_TEST_RECIPIENT`; that must be the Resend account owner's address. This is a provider test restriction, not a verification bypass. A free pages.dev website supplies no DNS ownership for verifying an email sender domain. Multi-recipient beta email is blocked until a domain you control is verified. [Resend restrictions](https://resend.com/docs/api-reference/errors#validation-error-6).

Before unrestricted registration, publish an accurate privacy notice and applicable terms/contact details, document collection purposes, provider processing, storage regions, retention/deletion/account recovery and incident handling, complete applicable Google verification/domain checks, verify sender ownership and implement an explicitly reviewed open-registration policy. No legal policy, ownership proof or public-readiness approval is invented here.

## Free-tier compatibility and limits

Atlas Free's supported MongoDB 8 replica-set model is compatible with the application's snapshot/majority transactions, TTL indexes, unique/partial indexes and collection/index creation. The app does not require oplog replay, admin writes, server-side JavaScript or disk-spilling aggregation. Startup checks a writable replica set with sessions (`hello`) and pins a separate `_auth_production` marker; a nonempty unmarked, development/test-marked or mismatched database is refused. Only empty infrastructure metadata/collections/indexes are initialized. Research defaults remain an explicit user action. No startup migration/restore/seed path is added.

This is a **documentation/source compatibility assessment**, not a live Atlas transaction certification. The selected cluster and network must still pass an isolated synthetic transaction and ownership smoke check after deployment approval. Large workspace restore/import transactions must fit Free limits; otherwise stop and reassess capacity, without weakening atomicity. Free storage is 0.5 GB including indexes, max 500 connections and 100 operations/sec; this app's pool remains five. [Atlas limits](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/), [unsupported commands](https://www.mongodb.com/docs/atlas/unsupported-commands/), [transaction requirements](https://www.mongodb.com/docs/manual/core/transactions-production-consideration/).

Render Free sleeps after 15 minutes of inactivity and may take about a minute to wake. It has ephemeral storage and cannot send SMTP on the usual ports; production uses Resend HTTPS. API requests wait up to 70 seconds at the edge/75 seconds in the browser. Errors explain unavailability; mutations are **never automatically replayed**. After a timeout, inspect current state before explicitly retrying. No artificial keepalive is installed. [Render Free](https://render.com/docs/free).

Pages Functions share the Workers Free quota of 100,000 requests/day; only API routes invoke them. Static assets stay separate. No guaranteed availability or paid backup is promised. Retain independent encrypted recovery exports; the previously accepted local-only recovery exception does not constitute off-host protection. The accepted Docker/Mailpit exception and historical published contact information remain disclosed. [Pages pricing](https://developers.cloudflare.com/pages/functions/pricing/).

## Later research transfer — proposal only

1. Obtain separate approval and choose one authoritative writer environment. Inspect current schemas/counts/ownership and latest research, rather than reuse the old migration baseline. Preserve both original local databases, existing recovery artifacts and a fresh encrypted recovery export; agree separately on off-host protection.
2. Rehearse against an isolated owned database before touching Atlas. Build an allowlisted BSON-preserving export of users, password hashes/credential versions, external identity issuer/subject, workspaces/memberships, all research/activity/history and workspace revision controls. Preserve IDs, dates, XP/streak/focus/achievement history and checkpoint identities exactly.
3. Exclude `auth_sessions`, `auth_tokens`, `auth_rate_limits`, dev/test ownership markers and environment/provider secrets. Keep the target's production marker/database identity. Require fresh authentication; do not copy browser sessions, live tokens, PKCE state or local encryption keys.
4. Fail on duplicate normalized email, external identity, membership or ID collisions, unrelated target records, dangling relationships or schema/version differences. No account cleanup, overwrite or automatic merge. If beta already contains the intended permanent email/Google identity, resolve that conflict explicitly before transfer; do not silently substitute its ID.
5. During the separately approved final cutover, suspend all writers briefly, capture the latest source, verify signed inventory/hashes and restore into an approved empty/staged target without `--drop` or oplog replay. Check Atlas transaction/ownership behavior with synthetic records, then validate account and research integrity before switching daily use. Counts alone are insufficient; classify legitimate activity and TTL effects. Preserve local sources read-only and recovery material. Any rollback must account for new cloud activity; never overwrite it with an old snapshot.

No export, import, database rename, migration code execution or real-data connection is part of this preparation.

The implemented guarded adapter, exact secure-access instructions and separate execution gates are documented in [Research transfer](RESEARCH-TRANSFER.md). Its isolated synthetic rehearsal does not authorize real-data transfer or certify the current Atlas inventory. See also [dependency remediation](DEPENDENCY-SECURITY.md).

## Verification and next gate

See [verification](VERIFICATION.md) for actual builds, targeted check counts, publication review and pending external checks. Do not deploy until the missing hostnames, independent secrets, Atlas access, provider/consent settings and beta delivery policy are configured, and branch creation/push/deployment are separately approved. No paid resource or unrestricted launch is authorized.
