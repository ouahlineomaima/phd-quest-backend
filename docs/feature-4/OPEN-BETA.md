# Feature 4 — open-beta preparation

Final status: B4 verification and all 9 B5 manual checks passed; Privacy/Terms wording is owner approved. The owner reports successful Resend sending-domain/outgoing delivery and Cloudflare incoming-support delivery. Planned sender: `PhD Quest <notifications@send.phd-quest.com>`. No live configuration change was made. See [RELEASE-CLOSURE.md](RELEASE-CLOSURE.md); the owner accepts the current research-only export coverage temporarily for this release; full operational backup tooling is deferred. Prior preparation-only statements below are historical evidence.

## Exact production settings after separate approval

```text
NODE_ENV=production
APP_RUNTIME_MODE=auth-production
AUTH_PUBLIC_ORIGIN=https://phd-quest.pages.dev
AUTH_ALLOWED_ORIGINS=https://phd-quest.pages.dev
AUTH_REGISTRATION_MODE=open
AUTH_EMAIL_PROVIDER=resend
AUTH_GOOGLE_REDIRECT_URI=https://phd-quest.pages.dev/api/auth/google/callback
```

- **Unset** `AUTH_BETA_EMAILS` (or empty); a nonempty list is invalid in open mode. Missing/unknown registration modes still fail closed; allowlist/closed semantics are preserved.
- **Unset** `AUTH_RESEND_TEST_RECIPIENT` (or empty through the validated production runtime). A nonempty restriction is invalid in open mode. `AUTH_EMAIL_FROM` must remain a sender on an actually Resend-verified domain, with a matching production `AUTH_RESEND_API_KEY`. For example, `PhD Quest <support@phd-quest.com>` is suitable **only if that sender/domain is verified and configured**; the public contact confirmation does not prove DNS verification, inbox operation or delivery. `onboarding@resend.dev` cannot support open registration. Existing dev/test recipient restrictions are unchanged.
- Keep the existing production `AUTH_GOOGLE_CLIENT_ID` and encrypted `AUTH_GOOGLE_CLIENT_SECRET`. Authorized JavaScript origin remains `https://phd-quest.pages.dev`; login and explicit linking retain the one callback above. Owner reviews the actual Google audience/branding requirements and publishes the Privacy/Terms URLs on the consent configuration as applicable. No new scope or redirect is introduced.
- Preserve `AUTH_MONGODB_URI` targeting the existing `phd_quest_auth_production`, its current `AUTH_DATABASE_ID`, `AUTH_ENCRYPTION_KEY`, `AUTH_RATE_KEY` and `AUTH_PROXY_SECRET`. Never regenerate these or copy local/test credentials. Render supplies its existing `PORT`; no database rename, marker replacement or migration is needed.
- Pages production bindings remain `PHDQ_DEPLOYMENT_ENV=production`, `PHDQ_PUBLIC_ORIGIN=https://phd-quest.pages.dev`, `PHDQ_API_ORIGIN=https://phd-quest-api.onrender.com`; keep encrypted `PHDQ_PROXY_SECRET` matching Render. Preview API isolation is unchanged.
- The checked-in Render blueprint deliberately stays **closed**. No hosting setting is changed here. Apply any future open-mode/verified-sender bundle only through separate production approval, with these source changes already deployed.

## Preserved authentication behavior

One shared admission predicate is used by password registration and new Google identities. Open admission changes eligibility only: password accounts remain unverified until the existing browser-bound email flow succeeds; Google issuer/subject/token authority and verified-email rules remain. Google identities whose email authority is insufficient still require email verification. Existing-account email collisions require explicit linking, not automatic merging. Session creation, workspace isolation, origin/CSRF/proxy checks, credentials and all quotas are unchanged.

New essential cases in `test/production/runtime.test.cjs` cover explicit open configuration with no allowlist, invalid/stale/test-sender rejection, multiple mock email recipients, duplicate signup, unverified-login denial, unchanged Google email authority and registration quotas. Existing closed/allowlist, identity collision, OAuth and isolation evidence is retained. **No cases have been run for this source.**

## Public legal pages and owner review

- Public frontend routes: `/privacy` and `/terms`, linked from the landing footer and registration page, including Google signup. Sign-in also shows the links because Continue with Google can create a first account. Existing brand/theme/tokens and responsive landing styles are reused. No private-data or identity bootstrap is added to the legal component.
- Confirmed public support contact: `support@phd-quest.com`. Owner must confirm the inbox is monitored and usable; it is not a secret or proof of sender-domain verification.
- Privacy describes account/authentication data, research and social records, intentional social disclosure, essential cookies/storage, Google basic identity, Cloudflare Pages/Functions, Render, Atlas and Resend, retention limitations and manual rights requests. It makes no compliance, deletion deadline, end-to-end research encryption or recovery guarantee.
- Terms cover beta operation, acceptable use, account duties, retained research ownership and limited processing permission, independent backups and service limitations. No automatic account-deletion capability, governing jurisdiction or operator legal entity is invented.
- **Owner review before publication/open activation:** identify the responsible operator and applicable legal requirements; approve the policy/terms and signup assent wording; confirm provider locations/agreements and cross-border handling; define retention, privacy-request/identity-verification and manual deletion handling (including shared social history/recovery copies), incident contacts and any age/audience requirements. Public drafts do not establish these operational processes or certify legal compliance. Password change/self-service permanent deletion remain outside this task.

## Abuse and operational release gates

Existing defaults limit registration to 10/IP and 3/email per hour, resend/reset requests to their existing IP/email budgets, and Google starts/callbacks to their existing IP budgets. Trusted edge IP resolution and anti-enumeration responses remain. These controls bound individual sources; Origin/CSRF protection is not bot protection.

**Owner-accepted temporary gap for the planned release:** there is no application-wide registration/email sending budget, bot challenge/adaptive admission, or automatic pause when the provider quota is exhausted. Distributed sources or Google account farms can bypass per-IP pacing, consume password-hash CPU/storage and exhaust transactional email capacity. Account signup commits before email delivery; a delivery failure returns generic eligibility and leaves an unverified account. Pending accounts have no automatic retention cleanup. Social invitation/outbox traffic shares provider capacity; bounce/complaint handling is not a newly implemented automated suppression system.

The owner explicitly accepted this residual exposure temporarily during B4. Feature 4.2 must address registration security immediately after deployment, before other backlog work; mitigation implementation is not authorized in B4. Options for a separate scoped task include a shared send/admission budget and abuse challenge; this task does not implement new infrastructure or bypass existing limits. At minimum confirm provider quota/alerts, monitoring, a rapid manual return to closed admission, support ownership and a policy for pending accounts and failed verification. Simply raising limits is not a mitigation.

Also pending: verified-domain delivery and mailbox review, applicable Google publishing/branding readiness, legal/retention decisions, monitored support, current recovery coverage and consolidated source verification. No public-ready verdict or live provider evidence is claimed. A personal local-only recovery exception is not an off-host recovery guarantee for public users.

## Minimal additional verification — separately authorized

Include the two new open-registration cases in the planned consolidated B1–B3 backend run; reuse existing guard/OAuth/collision tests rather than repeating provider suites. One controlled synthetic password signup/verification/login and one mock Google signup/collision/verification case should demonstrate real account/workspace behavior without accessing production. Check the mocked verified-domain adapter with two recipients; later live delivery, DNS, inbox and Google Console readiness need separate approval.

Add one brief responsive dark/light public-route pass, signed out and signed in, covering direct navigation to both legal routes, theme persistence, keyboard/focus, footer/register links and readable text. Confirm no research request is made by the legal component. Run affected builds and changed-scope quality checks only with the consolidated authorization; do not start now.

Help & Guide impact: Account help now explains conditional open registration, continuing verification and the public legal/contact routes. Production/deployment instructions reflect the new explicit mode without changing live configuration. Existing B1–B3 work, local databases/configuration/fixtures and recovery artifacts remain intact; no commit/push/PR/deploy is authorized.
