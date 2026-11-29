# Security policies and operational limits

## Credentials and identity

Email canonicalization trims surrounding whitespace and lowercases the address, without Gmail dot removal, plus stripping or provider-specific aliases. DTO transformation changes email only. Passwords are preserved exactly: 15–128 Unicode code points (`Array.from`), maximum 1024 UTF-8 bytes, matching confirmation, and rejection of lone surrogates. No trim, Unicode normalization, composition rules or forced periodic changes. Do not apply future display-name/email transforms to password fields.

Argon2id uses 19,456 KiB memory, two iterations, parallelism one and a 32-byte output, with library-generated salts and PHC metadata. This meets the [OWASP Argon2id baseline](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html). Two expensive operations may run per process, with eight queued; excess work receives 429. Unknown password identities use a randomly salted startup dummy hash through the same bound. Upgraded parameters use `needsRehash` and transactional hash replacement. Response timing is not claimed to be constant or perfectly enumeration resistant.

Users are pending, active or disabled. Only active, verified accounts obtain/resolve sessions. Credential versions and user write fences coordinate registration, reset, login and linking. A reset increments the epoch, replaces the existing password identity, consumes/supersedes tokens and revokes all sessions atomically. A login that verified an older password cannot issue a session after that epoch changes. Internal account disable increments the epoch too; this is repository infrastructure, not a public admin/account-disable endpoint.

## Sessions and action tokens

Bearer values are 32 cryptographically random bytes (256 bits), encoded as 43-character base64url. Only SHA-256 digests are stored. Session JSON never includes raw bearer/digest values. Separate CSRF secrets are intentionally returned to authenticated JS and stored in session records; they are not bearer credentials. Multiple devices remain independent.

Seven-day idle expiry slides at most once per fifteen minutes; thirty-day absolute expiry is immutable. Explicit expiry/revocation/account checks run on lookup, independent of TTL. Touch writes condition on a still-valid, unrevoked session and cannot revive one. Coalescing means activity within the last fifteen minutes may not extend the idle deadline. Sensitive writes revalidate/fence the session and account inside their transaction. All-session/individual revocation and Google linking require authentication within five minutes. Password accounts can reauthenticate; Google-only users can complete a fresh Google login to obtain a recent session.

Purpose-bound verification tokens expire after 24 hours; reset after 30 minutes; OIDC state and pre-auth flow after ten minutes. Token lookup enforces purpose, expiry, unused and unsuperseded state. Resend supersedes old verification/reset actions. Email verification is an explicit POST, with requesting-browser binding or current password proof for cross-browser confirmation. It issues no session. Reset does not verify a pending account or create a password for a Google-only account. Confirmation failures do not reveal token contents. Email links use configured trusted origin and URL fragments, not Host headers or query strings.

PKCE verifiers are encrypted using Node AES-256-GCM with a random IV, authentication tag and transaction-specific associated data. Keys are distinct from rate-bucket HMAC keys. Provider access/refresh tokens are neither persisted nor returned. Key rotation/recovery for existing OAuth transactions can simply let their ten-minute TTL expire; future operational key management is a deployment task.

## OIDC and linking

The [openid-client library](https://github.com/panva/openid-client/tree/v6.9.1) performs code/PKCE/state/nonce/issuer/audience/expiry validation. `enableNonRepudiationChecks` explicitly requires JWT signature verification through issuer JWKS for the code flow. Configured redirect is fixed; issuer and metadata endpoint origins are checked. Real dev uses only Google's HTTPS issuer/endpoints. A loopback insecure mock issuer is allowed exclusively under auth-test; it cannot enable dev/production override.

State is claimed once transactionally before external code exchange. Failures/cancellation require starting again. Browser digest must match. Linking additionally binds the initiating user, credential epoch and still-live initiating session, with recent-auth checks before and after provider exchange. Stable issuer/subject identify Google users. Matching email never auto-links, transfers or merges identities; unique indexes protect races. Google-verified Gmail/Googlemail or matching verified hosted-domain claims can establish ownership; other addresses require PhD Quest verification. No automatic reactivation of disabled accounts occurs.

## CSRF, request bounds and rate limits

All ordinary auth mutations require an exact configured Origin, JSON and `X-PhDQ-Auth: 1`, plus flow/session CSRF except the guarded bootstrap that creates a flow. CORS allows credentials only for exact loopback origins. SameSite=Lax is defense in depth. OIDC callback is the explicit GET protocol exception and uses its own browser/state/nonce/PKCE protections. Logout is retriable with fresh flow CSRF after revocation. No global guard or blanket `/auth` exemption is applied to legacy research routes.

Request bodies are limited to 8192 bytes, strict DTOs whitelist fields and reject unknowns/objects, and existing errors omit input values. Forwarding headers are ignored (`trust proxy=false`); rate sources use the socket peer. Future Cloudflare/proxy trust requires explicit verified configuration, not accepting arbitrary X-Forwarded-For.

Initial fixed-window Mongo limits (IP / account; zero means no account bucket):

| Action             |  IP | Account | Window     |
| ------------------ | --: | ------: | ---------- |
| flow               |  60 |       0 | 15 minutes |
| register           |  10 |       3 | 60 minutes |
| login              |  40 |      10 | 15 minutes |
| verify             |  30 |       0 | 15 minutes |
| resend / forgot    |  10 |       3 | 60 minutes |
| reset              |  20 |       0 | 15 minutes |
| google start       |  30 |       0 | 15 minutes |
| callback           |  60 |       0 | 15 minutes |
| link               |  10 |      10 | 15 minutes |
| session operations | 120 |     120 | 15 minutes |
| reauthenticate     |  20 |      10 | 15 minutes |

`AUTH_RATE_<ACTION>_IP` and `_ACCOUNT` allow bounded overrides. HMAC bucket keys avoid storing raw emails/IPs. Atomic Mongo increments/unique bucket-window indexes work across processes sharing keys and survive restarts. Duplicate-upsert races retry safely. Failed attempts count; there is no permanent account lockout. 429 includes `details.retryAfterSeconds` until window end. TTL removes buckets after two windows; denial does not depend on TTL removal. Fixed windows permit boundary bursts; no unsupported throughput guarantee is made.

Logs are allowlisted event names and optional opaque user IDs. No bodies, cookies, emails, query parameters, passwords, hashes, provider responses, codes or tokens are logged. OIDC exceptions and provider delivery failures are sanitized. Email transport debug logging is disabled. Resend is an implemented future adapter tested with fake HTTP, not an enabled production runtime. Its `resendFromEnvironment` factory validates `AUTH_RESEND_API_KEY` and `AUTH_EMAIL_FROM` and refuses missing credentials or unsafe sender values; transport/HTTP failures remain generic. Delivery failure preserves committed accounts and permits resend; there is no hidden logging/console fallback or unimplemented delivery guarantee.

Database growth follows accounts, identities (at most one of each provider/account), unexpired sessions/actions and rate buckets. TTL expires idle/absolute sessions and actions, while retained revoked sessions last until their prior expiry. Public-release gates still include all research authorization, user/workspace isolation, deployment memory/proxy/cookie/Atlas behavior, live Google, owned sender/domain and real Resend delivery. This isolated foundation is not a deployable multi-user research service.
