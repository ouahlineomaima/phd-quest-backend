# Authentication and authorization design

**Proposal only.** The current [AppModule](../../../src/app.module.ts#L17), [HTTP configuration](../../../src/common/configure-api.ts#L16), [environment contract](../../../src/config/environment.ts#L3) and [global write guard](../../../src/database/application-write.ts#L6) contain no authenticated account/workspace context. Preserve the existing `api/controllers`, `api/dtos`, `business/services` and `persistence/{models,repositories,interfaces,enums}` folders for new auth, users, workspaces and memberships modules. Do not implement these modules during Stage A.

## Conceptual entities

```mermaid
erDiagram
  USER ||--o{ AUTH_IDENTITY : authenticates_through
  USER ||--o{ AUTH_SESSION : has
  USER ||--o{ AUTH_TOKEN : receives
  USER ||--o{ MEMBERSHIP : joins
  WORKSPACE ||--o{ MEMBERSHIP : contains
  USER ||--o| WORKSPACE : personal_owner
  WORKSPACE ||--o{ RESEARCH_RECORD : scopes
  USER ||--o{ PERSONAL_ACTIVITY : earns
  WORKSPACE ||--o{ PERSONAL_ACTIVITY : contextualizes
```

The following conceptual TypeScript contracts describe responsibilities, not implementation files. IDs are server-issued ObjectIds; enum values are closed validated sets. All entities have createdAt/updatedAt unless immutable.

```typescript
interface User {
  id: Id;
  emailNormalized: string;
  displayName: string;
  status: 'pending_verification' | 'active' | 'disabled' | 'pending_deletion';
  emailVerifiedAt: Date | null;
  timezone: string;
  securityEpoch: number;
  deletionRequestedAt?: Date | null;
}
interface AuthIdentity {
  id: Id;
  userId: Id;
  provider: 'password' | 'google';
  issuer?: string;
  subject?: string;
  passwordHash?: string;
  credentialChangedAt?: Date;
  linkedAt: Date;
}
interface AuthSession {
  id: Id;
  userId: Id;
  tokenHash: string;
  csrfToken: string;
  authenticatedAt: Date;
  lastReauthenticatedAt: Date;
  idleExpiresAt: Date;
  absoluteExpiresAt: Date;
  expiresAt: Date; // cleanup bound, min(idle, absolute)
  revokedAt: Date | null;
  securityEpoch: number;
  mutationFence: number;
  deviceLabel?: string;
}
interface AuthToken {
  id: Id;
  userId?: Id;
  purpose: 'verify_email' | 'reset_password' | 'oidc_transaction' | 'preauth_flow';
  tokenHash: string;
  expiresAt: Date;
  consumedAt: Date | null;
  browserBindingHash?: string;
  expectedEmailNormalized?: string;
  oidc?: {
    nonce: string;
    pkceVerifierEncrypted: string;
    intent: 'login' | 'link';
    returnPath: string;
  };
}
interface Workspace {
  id: Id;
  name: string;
  type: 'personal' | 'shared';
  createdBy: Id;
  personalOwnerId?: Id;
  status: 'provisioning' | 'active' | 'suspended' | 'pending_deletion';
  provisioningVersion: number;
  settings: { calendarTimezone: string; weeklyBaselineMinutes: number };
}
interface WorkspaceMembership {
  id: Id;
  userId: Id;
  workspaceId: Id;
  role: 'OWNER' | 'ADMIN' | 'MEMBER' | 'VIEWER';
  status: 'pending' | 'active' | 'revoked';
  authorizationVersion: number;
  mutationFence: number;
  activatedAt?: Date | null;
  revokedAt?: Date | null;
}
```

AuthIdentity stores either a password hash or stable Google issuer/subject, never a required password for Google-only users. Password identity has no fabricated provider subject. No Google API refresh/access token is needed for login-only scopes; discard provider tokens after verified authentication. PKCE verifier is short-lived confidential transaction material, encrypted with a versioned server key if persisted. Do not persist authorization codes or raw bearer/reset/verification tokens.

## Indexes, validation and deletion

| Entity                                       | Proposed database constraints                                                                         | Lifecycle / deletion boundary                                                                                                                                           |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| User                                         | unique emailNormalized; status/cleanup query indexes as needed                                        | Strict email/timezone/display-name validation; account state checked on every authentication. Never infer an existing data owner from first registration                |
| AuthIdentity                                 | unique `{userId,provider}` in v1; partial unique `{provider,issuer,subject}` for Google; userId index | Validate provider-specific fields; no hash in user DTOs. Linking needs recent reauthentication; unlink cannot remove the last viable login method                       |
| AuthSession                                  | unique tokenHash; `{userId,revokedAt}`; single-field TTL `{expiresAt:1}` with expireAfterSeconds 0    | Enforce revocation, active user and both expiries on each request. Rotate after authentication/privilege-sensitive reauthentication; deletion/recovery revokes sessions |
| AuthToken                                    | unique tokenHash; `{userId,purpose,consumedAt}`; single-field TTL expiresAt                           | Consume atomically using purpose, expiry and unused state in the transaction that applies its action. TTL lag never makes an expired token valid                        |
| Workspace                                    | partial unique `{personalOwnerId:1}` where type=personal; personalOwnerId required for personal type  | Exactly one personal workspace per user, including inactive/pending ones. Application must enforce personal owner consistency and deny shared type in v1                |
| Membership                                   | unique `{workspaceId,userId}`; `{userId,status}`                                                      | No duplicate membership on provisioning retries; state/role/authorizationVersion revalidated for each operation                                                         |
| AuthRateLimit (supporting operational model) | unique `{bucketKey,windowStart}`; TTL expiresAt                                                       | GLOBAL authentication operations, keyed by HMAC of target/IP and action; atomic counters shared across instances. Not research data or a workspace-owned record         |

Membership, session, workspace ownership and references need transactional checks in addition to indexes; indexes do not implement foreign keys. Password changes, token consumption, session revocation and user status changes must be atomic where security depends on them. Email delivery happens after commit, never inside a retried database transaction. On delivery failure keep the account pending and allow a throttled explicit resend with a new token; do not retain raw mail-link tokens for retry or roll back into an inconsistent half-account. Operational delivery metadata must not contain the link.

Ownership classification for these future entities: User, AuthIdentity and AuthSession are USER; user-bound AuthTokens are USER while anonymous preauth/OIDC transaction rows are restricted GLOBAL auth operations until bound to an account; Workspace is the WORKSPACE boundary itself; Membership is USER_AND_WORKSPACE authorization metadata; AuthRateLimit is GLOBAL operational metadata. None is automatically included in a research backup. These proposed entities are not counted as existing collections in the audit inventory.

Future Mongoose schemas should use strict field handling, required ownership/provider-specific fields, closed enums, immutable identity/creation fields and explicit DTO serialization. Mark credential/token material excluded from ordinary projections; auth repositories opt into it only for verification. Do not serialize an AuthSession/AuthIdentity document directly. User/workspace/member/account lifecycle changes occur through narrow business methods, not generic update objects. Account deletion revokes all identities/sessions/tokens and removes only an approved personal-workspace graph; research restore never deletes these account records.

## Password and account policy

Recommended v1 policy: at least 15 Unicode characters, up to 128 characters with a separate 1 KiB UTF-8 byte bound; permit spaces, paste and password managers; do not trim, truncate or silently normalize passwords. Reject known common/compromised values through a reviewed bounded mechanism, without logging submitted passwords. Return the same public login/recovery/registration outcome for absent, pending, disabled or wrong-password cases where practical; perform a fixed dummy hash verification for nonexistent users after rate limits. Infrastructure errors remain distinguishable from bad credentials for recovery without exposing account existence. These are proposed defaults to test, not new approved product features. [OWASP authentication guidance](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html).

Use Argon2id with a unique library-generated salt and PHC-encoded parameters. Start benchmark evaluation at 19 MiB, two iterations and one lane or stronger; never lower the security floor to fit an overloaded service. Bound concurrent hash work and its queue before allocating memory; reject overload safely. Rehash on successful login when the stored policy is obsolete. [OWASP password storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).

Normalize account email by trimming and applying an explicitly documented case-insensitive mailbox policy; validate length/syntax and normalize the domain consistently. Do not strip plus tags or Gmail dots. Email changes require recent reauthentication and proof of the new address; they do not change stable Google subject identity. Verification and recovery use purpose-bound random single-use tokens, generic responses and throttled delivery. Suggested expiry: 24 hours for email verification, 15 minutes for password recovery; reset does not automatically sign in and revokes existing sessions atomically. [OWASP recovery guidance](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html).

Prevent pending-account pre-hijacking: an emailed verification link must not silently activate a password chosen by an unrelated earlier registrant. Bind activation to the initiating registration browser/pending credential-authenticated context, or require credential reauthentication. On another device, prove both pending credential ownership and email, or use the explicit recovery flow to replace the pending credential and revoke old sessions before activation. A token link does not automatically log the browser in. Duplicate public registration never overwrites an existing identity or grants a session merely from an email match.

## Opaque sessions, cookies and CSRF

Use `randomBytes(32)` encoded base64url for bearer session tokens and store only their SHA-256 lookup digest. This is standard random-token construction, not a custom protocol; comparison and cryptography use maintained platform/library APIs. The synchronizer CSRF token is a separate random value stored in the session and returned only to its authenticated same-origin client; it is not the bearer token. Never place the bearer in response JSON, URLs, logs or browser storage.

Production cookie: `__Host-phdq_session`, Secure, HttpOnly, Path=/, no Domain, SameSite=Lax for the recommended same-site arrangement. Cookie clearing must use matching attributes. Development may use a distinct localhost-only non-Secure name; production startup must reject insecure auth configuration. Proposed session limits are 30 minutes idle and seven days absolute, with fresh reauthentication within five minutes for restore, account deletion and identity changes. Authenticated GETs check expiry without renewing it; a CSRF-protected refresh POST can extend idle expiry after recent genuine visible interaction, never beyond the absolute limit. Timer polling alone must not keep a login alive. [OWASP session guidance](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).

All cookie-authenticated writes require a session-bound CSRF header and exact trusted browser Origin, with Fetch Metadata as additional defense. SameSite and CORS are supplementary. Keep JSON-only research mutations. A narrow pre-auth flow POST can create a short-lived browser-bound CSRF/OIDC transaction; login, register and recovery submissions use it. Do not exempt all `/auth` writes from CSRF. OIDC callbacks are an intentional protocol exception protected by state/browser binding/nonce/PKCE, not a generic bypass. Never globally trust client Host/forwarded headers. [OWASP CSRF guidance](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html).

Implement MongoDB-backed atomic throttling for login (IP + normalized-account pseudonym), registration, verification/resend, recovery, OIDC initiation/callback and session refresh. Bound payload size and hash queue; return 429 with bounded Retry-After and generic account messaging. Initial numeric limits are engineering defaults validated in Stage B; avoid permanent account lockout usable for denial of service. An in-memory Nest throttler alone is insufficient across instances. No Redis is justified by this audit. TTL only cleans up: [MongoDB TTL timing](https://www.mongodb.com/docs/manual/core/index-ttl/) explicitly permits expired rows to remain, so queries must enforce expiry.

## Google OpenID Connect and linking

Use a maintained OIDC client for authorization-code flow with PKCE S256, random state and nonce, exact configured HTTPS redirect URIs, fixed trusted discovery issuer/JWKS and bounded network timeouts. Store one-use transaction state bound to the initiating browser; the callback validates signature, issuer, audience/authorized-party where applicable, expiry, state, nonce and PKCE before resolving the stable `(issuer, sub)` identity. Request only openid/email/profile; do not request offline Google API access. [Google OIDC documentation](https://developers.google.com/identity/openid-connect/openid-connect).

Do not merge accounts because email strings match. If a new Google subject's email is already registered, require authentication to that existing account and a separate recent-reauthenticated linking flow with recorded `intent=link`; enforce unique subject association transactionally. For Google-hosted verified addresses, validated provider claims can establish email verification; for third-party addresses Google does not control, require local address verification before activating research access. [Google server-side identity verification](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token) explains the authoritative-address distinction. Existing linked subjects remain stable when their email claim changes; canonical email is not silently overwritten. Google-only password setup/recovery must not become an email-match backdoor.

Library candidates, not installed: `argon2` (node-argon2) for PHC password hashing/verification, and `openid-client` 6.x for OIDC. The [argon2 maintainer manifest](https://raw.githubusercontent.com/ranisalt/node-argon2/master/package.json) declares CommonJS and a Node engine compatible with Node 24; native-binary availability must be tested on the selected Render image. [openid-client's runtime documentation](https://github.com/panva/openid-client#supported-runtimes) uses Node 20 as its baseline and documents Node 24-compatible require(ESM). Existing backend is strict CommonJS/TypeScript 5.9.3. Pin and test exact releases, transitive engines, exports/types, licensing and advisories in Stage B; engine compatibility is not an executed integration test. Nest guards/services can wrap these libraries directly; Passport or JWT bearer sessions are not required. [Nest authentication integration](https://docs.nestjs.com/security/authentication) supports guard-based boundaries without prescribing this application's session architecture.

## Future endpoint allowlist

These routes are proposed, not present in the 80-route current inventory. Public means session-exempt, not exempt from payload, origin, CSRF-flow, token-purpose or rate controls. All research APIs require authentication; operational maintenance is never a public auth endpoint.

| Method / proposed path                                                                             | Access and checks                                                                                                                                           |
| -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET `/api/health`                                                                                  | Minimal public status only; detailed diagnostics separately protected                                                                                       |
| POST `/api/auth/flow`                                                                              | Public, trusted-origin JSON, strict rate limit; short-lived browser-bound preauth CSRF transaction                                                          |
| POST `/api/auth/register`, `/api/auth/login`                                                       | Public with valid preauth flow/CSRF and abuse limits; generic account outcomes                                                                              |
| POST `/api/auth/email/verify`                                                                      | Purpose/expiry/single-use verification token plus pending credential/browser activation binding; no automatic login                                         |
| POST `/api/auth/email/resend`                                                                      | Generic public flow or restricted pending session; CSRF, account/IP delivery limits                                                                         |
| POST `/api/auth/password/forgot`, `/api/auth/password/reset`                                       | Generic public flow; reset additionally requires valid one-use purpose-bound token                                                                          |
| POST `/api/auth/google/start`                                                                      | Public login intent only with preauth CSRF/browser binding; never accepts an unauthenticated link intent                                                    |
| GET `/api/auth/google/callback`                                                                    | Explicit protocol callback; validated state/browser binding/nonce/PKCE and one-use consume. Intent/target account comes from the stored transaction         |
| GET `/api/auth/me`, `/api/auth/csrf`                                                               | Authenticated account/session scope, not workspace research; no provisioning or idle renewal on GET                                                         |
| POST `/api/auth/session/refresh`, `/api/auth/logout`                                               | Current session + CSRF; bounded idle renewal or revocation. Clearing an already-expired cookie is idempotent but must still satisfy origin/flow protection  |
| GET `/api/auth/sessions`; POST `/api/auth/sessions/:id/revoke`, `/api/auth/sessions/revoke-others` | Authenticated own-user sessions only; sensitive operations require recent reauthentication                                                                  |
| Identity link/unlink, password/email changes, account export/deletion request                      | Explicit authenticated own-account routes with recent reauthentication and CSRF; no arbitrary userId selector; final paths decided with their DTO contracts |

Verification/recovery links should open dedicated frontend auth pages without consuming tokens on GET, so mail scanners do not activate accounts. Keep purpose tokens out of request logs/referrers (for example, parse a link fragment into memory, immediately remove it from browser history, and submit a protected POST). They are different from the session bearer, which must never appear in a URL. Return URLs are independent allowlisted relative paths, never token-bearing links.

## Trusted authorization context and permissions

```typescript
interface AuthorizedScope {
  readonly userId: Id;
  readonly sessionId: Id;
  readonly workspaceId: Id;
  readonly membershipId: Id;
  readonly role: 'OWNER';
  readonly authorizationVersion: number;
  readonly permissions: ReadonlySet<Permission>;
  readonly authGeneration: string;
}
```

Recommended guard order: opaque SessionGuard → active User → WorkspaceGuard resolves requested/default personal workspace and active membership → active personal type/OWNER allowlist → PermissionGuard → controller decorator exposes a branded immutable context. A body/header/route workspace ID is a requested destination only; reject conflicting selectors. The first release can derive the personal workspace without a selector, while retaining an explicit typed context for future switching. No client userId is accepted as ownership, including nested DTOs, imports or backups.

Pass scope explicitly to business services and repositories, followed by the Mongoose session where relevant. Existing singleton service instances can remain stateless; avoid request-scoped providers and implicit AsyncLocalStorage ownership. Existing diagnostic request context is for correlation, not authorization. Scheduled jobs receive a separately authorized typed system capability with an explicit workspace and narrow purpose. Platform maintenance has a different interface and credentials; ordinary services cannot synthesize an unscoped request.

Permission registry: `planning.read/write`, `goals.read/write`, `roadmap.read/write/import`, `skills.read/write/initialize`, `meetings.read/write`, `supervisors.read/write`, `progress.read`, `task.complete`, `focus.read/write/apply`, `achievements.read/evaluate`, `workspace.export/restore`, and account/session management permissions outside workspace research. V1 grants the documented set only to an active OWNER of an active personal workspace. Unknown permissions, other roles and shared type deny. Future roles have no inherited access until explicit policies/tests exist; no custom role editor or organization hierarchy is proposed.

For writes, revalidate authorization inside the actual transaction. Conditionally touch the authenticated session and membership fences while still active/unexpired and at the expected authorization version; revocation/role changes update the same records so races conflict and retry with fresh checks. User deactivation revokes its sessions transactionally. Then increment only the selected workspace's control revision. A fixed order (session → membership → workspace control → domain) reduces deadlock/retry risk. Authentication-fence contention is per session/membership, not a shared research revision across unrelated users; previews do not compare mutable last-seen counters. Read-only requests check authorization and use scoped snapshot reads without business writes. An already-authorized in-flight read can finish before a concurrent revocation; never serve cached data to a newly resolved identity. Sensitive exports require fresh authorization at execution and private/no-store delivery.

## New-account provisioning

1. Registration transaction creates a pending User, password identity, empty provisioning personal Workspace, pending OWNER membership, scoped control and verification token digest. Unique email, personalOwnerId and membership constraints arbitrate concurrent/retried requests. Never query unowned research data to decide what belongs to the registrant.
2. Verified activation transaction changes account/workspace/membership states and initializes a fresh 13-level roadmap and eight locked achievement records from source definitions. No tasks, goals, earned XP, activity, Focus history, supervisor records or research notes are copied. Keep starter Skill Tree initialization as an explicit authorized action, with per-workspace marker/uniqueness and manual proficiency defaults.
3. A verified Google registration can execute the equivalent active provisioning transaction after provider/email checks. Duplicate callbacks resolve the existing stable identity and resume provisioning idempotently; a provisioningVersion records completed initialization. Broken partial states fail closed and resume via an explicit command, never a GET.
4. Sessions grant research permissions only after active verification/provisioning. Pending accounts receive limited verification/recovery access. Email outages do not expose a half-provisioned workspace. Background cleanup of abandoned empty registrations needs a reviewed retention policy.

## Frontend account isolation

Split public/auth layouts from onboarding and the protected existing research Shell. Keep the approved planning UI. A root AuthState resolves `/auth/me` before mounting research state; do not construct FocusTimer/GamificationState against anonymous research endpoints. Auth guards improve navigation only; backend guards enforce security.

Use one auth generation on every account/workspace transition. Cancel HTTP requests, stop client polling, destroy the protected route injector/subtree, close root dialogs and clear every state holder listed in [01](01-current-architecture-inventory.md#frontend-inventory-s). Check captured generation again before accepting Promise or Observable responses. Reset theme to a safe device default before loading optional account preference. Quarantine the unowned legacy local timer; never submit it as the newly signed-in user without an explicit verified adoption path. Clear backup previews, toasts, task-detail Maps and all root planning snapshots. No long-lived authentication secret goes into localStorage/sessionStorage.

A centralized interceptor handles 401 by clearing private state and navigating to login once, without replaying mutations; 403 preserves identity and reports denied action; 404 conceals inaccessible records. Preserve only allowlisted relative internal return paths (reject schemes, `//`, backslashes, encoded bypasses and auth callback loops), never drafts/tokens. Cross-tab account changes broadcast invalidation only, not tokens or records. Namespace Focus synchronization by authenticated identity/workspace, or treat every message solely as a reauthorization/refetch signal. Revalidate on browser back/forward restore; private HTTP responses must not be cached.

## Focus, account lifecycle and deferred extension

Logout revokes the current auth session and clears its browser cookie/state; logout-other-devices revokes only that user's selected sessions. Neither action pauses/stops the running timer or awards XP. Expiry/network loss behaves the same: suppress private client data and require login to refetch the continuing user-owned timer. Another device logged into the same account can recover/control it with membership checks and current edit version. A different account cannot see, claim, stop, correct or apply it. Future workspace switching must display the existing user's timer origin rather than silently moving it or starting a second timer.

Account deactivation denies access and revokes sessions. Permanent deletion is a separate recent-reauthenticated, explicitly confirmed operation: export option, reviewed grace/retention policy, personal-workspace-only deletion predicates, separate credential/token cleanup and recovery verification. During a grace period retain timer anchors without synthetic stop/completion events; final erasure removes data without generating rewards. Future shared membership removal must not delete shared research, and sole ownership requires an explicit transfer/deletion policy before shared mode can launch. Retain audit attribution only under a reviewed minimization/retention policy; do not claim legal compliance.

The future browser extension needs a separate revocable, least-privilege client grant bound to user/workspace/task and the same authoritative timer. Do not assume browser cookies work safely across extension origins, broaden CORS to extensions, or build extension authentication now. A later standards-based authorization flow is an extension boundary, not a reason to complicate the initial web cookie design.
