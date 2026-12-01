# Stage E Mission 3 provider configuration

**STAGE E ACCEPTED; CLOSURE READY - 2026-12-01.** The user approved Stage E manual tests and explicitly accepted the documented Docker/Mailpit exception without further investigation. Existing live-account, automated and preservation evidence supports accepted closure with disclosed unexecuted checks. Exact preservation of lost test emails is not claimed. Stage F, migration, deployment, merge and push remain unauthorized.

## Configuration contract

`infra/docker-compose.auth.yml` loads the existing ignored `infra/.env.auth`. Removing its hard-coded `AUTH_EMAIL_PROVIDER` override lets that file select the adapter. Unset selection still defaults to Mailpit. Compose continues to fix the isolated database, backend port 3100, public origin 4300 and local SMTP connection. Never dump resolved Compose configuration: it contains secrets.

`validateAuthEnvironment` permits Resend only through explicit `AUTH_EMAIL_PROVIDER=resend` in `auth-dev`, with a nonempty validated key, explicit valid sender and one valid `AUTH_RESEND_TEST_RECIPIENT`. The adapter compares the full normalized destination with that address before HTTP; aliases, display-address lists and other recipients are rejected. Provider failures remain generic. There is no fallback. `auth-test` accepts memory delivery only; the original production-startup prohibition remains in force.

The existing Resend adapter sends through HTTPS with its existing timeout. Mailpit still rejects addresses outside `.test`/`.invalid`. The obsolete plain-text Stage B email wording is corrected. No email package, architecture, public endpoint, research contract or database schema changes are introduced.

## Local entry

Open `D:\PhD\phd-quest\phd-quest-auth-stage-b\infra\.env.auth` directly in the local editor. Edit the existing entries rather than replacing the file; preserve encryption/rate keys and every unrelated setting. Remove duplicate entries for edited names. Never paste credentials into chat, a command line, screenshots or tracked files.

```dotenv
AUTH_PUBLIC_ORIGIN=http://localhost:4300
AUTH_ALLOWED_ORIGINS=http://localhost:4300
AUTH_GOOGLE_CLIENT_ID=<enter locally>
AUTH_GOOGLE_CLIENT_SECRET=<enter locally>
AUTH_GOOGLE_REDIRECT_URI=http://localhost:4300/api/auth/google/callback
AUTH_EMAIL_PROVIDER=resend
AUTH_RESEND_API_KEY=<enter locally>
AUTH_EMAIL_FROM=PhD Quest <onboarding@resend.dev>
AUTH_RESEND_TEST_RECIPIENT=<enter the one permitted recipient locally>
```

Leave `AUTH_OIDC_TEST_ISSUER` unset. The test recipient must be both the existing account's email and the email permitted by the Resend shared testing sender. If those differ, stop before sending; a verified sending domain or separately approved provider configuration is required. The shared sender is not a public-registration configuration. See [Resend's shared-domain restriction](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain).

Google's authorized JavaScript origin is `http://localhost:4300`. Signup, login and explicit Account linking all use the single authorized redirect `http://localhost:4300/api/auth/google/callback`. The linking command initiates that flow; `/auth/complete` is an internal return path. No redirect at port 3100 is required. Keep the external application in Testing with the authorized user and existing OpenID/email/profile scopes.

The environment file is excluded by Git and Docker context ignore rules. `npm run auth:config:status` (Node 24, after `npm run build:auth`) validates the effective isolated settings internally and prints **booleans only**. Its exit status is 1 until all required activation settings are valid and present. It does not contact providers, send email, write configuration, restart services or mutate data. Do not use environment dumps to diagnose a failure.

## Activation gate

Wait for the user to confirm local entry and authorize activation. Then recheck sanitized status and rebuild/recreate **only** the existing isolated auth backend using the existing Compose project and service. Retain MongoDB, Mailpit, messages, volumes and the native frontend 4300 process. Keep the original frontend 4200 and backend 3000 available under the user's subsequent explicit authorization below. Do not change keys or accounts to repair configuration.

After activation, pause for the user's manual verification, login, empty-workspace choice, explicit Google linking, Google login and recovery-delivery acceptance. Keep their research destination empty. Do not automate authentication, email action links, consent, reset, unlinking or account recreation. Separate live Google signup needs a separately authorized identity. Production proxy/domain/Secure-cookie verification remains deferred to deployment; deployment is not authorized.

## Automated safety

Provider tests use fake keys and injected HTTP; no live messages or Google calls. The disposable API harness rejects live email settings and external Google clients before reserving a database. Browser tests launch their own frontend on 4301 and a temporary API with signed mock OIDC and synthetic Mailpit recipients; they retain the user's 4300/3100 runtime. The child frontend receives no inherited provider environment variables. No new dependencies or infrastructure are introduced.

## Backend verification

The final server set passes **142 entries: 130 individual cases and 12 parent groups**, with zero failures/skips/cancellations/todos in 97.192 seconds. This includes the 11 new provider cases plus retained authentication, workspace authorization, transaction races, empty/default intent, research isolation, activity/timers and portability tests. `test:auth:unit` and the existing research-isolation runner now include provider tests.

Auth TypeScript build, normal Nest production build, existing scoped ESLint with zero warnings, repository-wide formatting and diff checks pass under Node 24. At the pre-activation checkpoint the Docker image had not yet been rebuilt/applied; authorized activation is recorded below. At that pre-entry checkpoint, `auth:config:status` reported the file present/ignored but credentials absent (expected exit 1); later authorized activation validated presence without exposing values.

A fresh read-only comparison at 21:35 UTC preserves every sorted record digest, ownership count and index in both persistent databases: real research remains 141 records / 13 collections / 30 indexes / revision 463; auth-dev remains 10 records / 21 collections / 54 indexes. No transient expiry difference was observed in this comparison. The permanent account remains pending verification with password identity and no workspace membership. All 53 pre-existing Mailpit messages remain. Final browser, screenshot, preservation and manual/live acceptance evidence is recorded in the frontend worktree's Stage E Mission 3 verification report.

At 22:08 UTC, after the user recovered Docker Desktop, the original application containers had also auto-started. The agent stopped only those two containers to restore the required isolated scope. The original research collections and all auth-dev records still match their hashes and indexes, but the legacy control record's revision is now 465 rather than 463. Mailpit was empty after recovery, so the original messages are no longer preserved. The existing isolated backend still runs its unchanged Mission 2 image. No revision reset, message reconstruction, migration or volume operation was attempted. The original strict preservation criterion is **not a PASS**; the frontend report records the external recovery differences and a separate post-recovery test comparison.

After the final 22:16 UTC comparison, the user explicitly authorized access to the original app to save today's work and maintain their streak. Only the existing original backend 3000 and frontend 4200 were started, without rebuilding. They are intentionally left running; their later startup writes and user edits are authorized activity after the snapshot. This supersedes the earlier instruction to keep those two services stopped, while provider activation, data migration and Stage F remain unauthorized.

## Authorized Dec 1 activation

Built and applied only the existing isolated auth-backend image (`sha256:a43cf1f1847573a3192b52970d63e95fc74aed178b2931b8ced85b387ce5fc24`). All Docker containers were found stopped, so the existing MongoDB dependency was started. Native frontend 4300 was retained; original app containers and Mailpit remained stopped. Running-container validation confirms auth-dev mode, Google presence/live issuer/shared callback, explicit Resend and its single-recipient restriction without exposing configuration values. Backend, proxied API and frontend return HTTP 200; backend and MongoDB are healthy. No personal login, email send, consent, verification or recovery action was automated.

Fresh before/after activation snapshots preserve every record digest, ownership field and index: original research 143 records / 13 collections / 30 indexes / revision 468; auth-dev 10 records / 21 collections / 54 indexes. The user's intervening original-app work is included in this fresh baseline. No transient differences occurred. The permanent account remains pending verification with its password identity and no memberships. The earlier Docker-recovery/Mailpit preservation failure remains disclosed separately. The 268 existing automated entries were reused; only configuration, build, health and read-only preservation checks ran for activation. Continue with the frontend Mission 3 manual-acceptance guide and wait for user results before Stage E acceptance; no Stage F work is authorized.

## Initial user-confirmed existing-account live results

The user reported all four requested workflows passed. This manual attestation covers live Resend verification and recovery delivery, explicit email verification, password login, empty setup, explicit Google linking/sign-in and retained account/workspace identifiers. Read-only observations confirm the resulting active/verified state and linked methods, with one empty workspace. Verification/linking/session/provisioning/recovery changes are authorized user activity after the activation snapshot. The agent made no account/database changes and reran no suites. At this initial four-step confirmation E-M3-04/05/07 became PASS; broader acceptance and the exception disposition were not yet granted. The later explicit final approval below supersedes that acceptance hold without rewriting the underlying evidence.

## Final Stage E acceptance

The user explicitly approved Stage E manual tests, accepted the Docker/Mailpit exception without further investigation and instructed documentation-only closure. Stage E is accepted and closure-ready. Existing retained logs confirm 268 passing entries (255 individual cases, 13 parents), zero failures/skips/cancellations/todos. No test suites, builds, service commands, provider flows or database investigations were repeated for closure.

Real research preservation is supported by original research-collection digests and the later fresh 143-record/revision-468 activation comparison; all account/index/ownership records match at their recorded pre-manual boundaries. The same permanent account is observed active/verified with Google/password methods, one membership and an empty research destination after the authorized manual flows. Explicit original-app work/startup, verification/linking, sessions, workspace provisioning/empty setup and recovery-token/rate activity are permitted user changes, not unintended test writes. No account reset, merge, migration or fabricated progress occurred.

Strict exact preservation of the earlier Mailpit test emails remains false: 53 originals are missing and the earlier control revision changed 463 to 465. The user accepted those differences; no reconstruction, revision reset, evidence rewriting or further investigation is performed. The frontend final matrix labels E-M3-15 ACCEPTED EXCEPTION, not exact-preservation PASS.

Disclosed unexecuted checks are separate live Google signup (no separate authorized identity), unavailable Firefox/WebKit, specific screen-reader/assistive-technology sessions not evidenced, and production domain/proxy/Secure-cookie checks deferred to deployment. User manual acceptance is recorded without inventing execution evidence. No unresolved implementation blocker is evidenced in the agreed accepted scope. Stage F remains a documentation handoff only and needs new explicit authorization. No application behavior, environment, account, service or database is changed for closure; local documentation commits only, with no deployment, merge or push.
