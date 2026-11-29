# Stage B — identity and authentication foundation

Stage B implements native NestJS account identity, password and Google OIDC authentication, verification, recovery, revocable opaque sessions, explicit Google linking, CSRF protection and distributed abuse controls. It creates no workspace, membership, research ownership, research migration or Angular authentication UI. Research authorization remains deferred. Nothing is published.

Implementation lives in the separate `feat/auth-stage-b` worktree, `D:\PhD\phd-quest\phd-quest-auth-stage-b`. The ordinary backend checkout remains on `main` at `99bc64d`, because it is mounted into the actively used watch server. Frontend `main` remains `f6c800c`. Review/merge this branch separately; switching the running checkout was deliberately avoided.

## Composition and persistence

`src/auth-main.ts` and `src/auth/auth-application.ts` compose only auth, users, email delivery and minimal health. `UsersModule` owns profile persistence. Auth API/controllers/DTOs/guards/decorators, business services and persistence models/repository follow the existing feature organization. Email delivery is a small adapter group rather than another framework. Controllers handle cookies; business services do not receive HTTP response objects. Persistence operations live in repositories.

New collections exist only in an approved isolated auth database:

| Collection         | Purpose and indexes beyond `_id`                               |
| ------------------ | -------------------------------------------------------------- |
| `auth_users`       | Canonical email unique; account lifecycle and credential epoch |
| `auth_identities`  | Unique user/provider; unique Google provider/issuer/subject    |
| `auth_sessions`    | Unique token digest; user/revoked lookup; expiry TTL           |
| `auth_tokens`      | Unique action digest; user/purpose/consumed lookup; expiry TTL |
| `auth_rate_limits` | Unique bucket/window; expiry TTL                               |

There are 16 indexes across these five collections, including their five `_id` indexes. A separate development/test ownership marker is infrastructure metadata. No auth initializer runs in the legacy application. Schemas and connections disable automatic collection/index creation; the auth repository checks the exact database name, existing collection allowlist and ownership marker before deliberate DDL.

Mongo transactions use the existing replica set, snapshot reads and majority writes. Auth does not use the research `applicationWrite` lock/revision. User/identity creation, action consumption/verification, credential replacement/session revocation, Google creation/linking and session creation are atomic. External email/provider requests occur outside transaction callbacks. User credential epochs and transactional write fences prevent stale password proofs or revoked linking sessions from winning races.

## Runtime boundaries

| Runtime                  | Behavior                                                                                |
| ------------------------ | --------------------------------------------------------------------------------------- |
| `legacy-local` (default) | Existing research app; no auth routes; host loopback binding                            |
| `auth-dev` + development | Auth-only API; exactly `phd_quest_auth_dev`; Mailpit; loopback origins                  |
| `auth-test` + test       | Auth-only API; UUID `phd_quest_auth_test_*` with existing ownership proof; memory email |
| Production / other modes | Startup refused until research authorization is implemented                             |

Inside Docker, Node listens on the container interface; published host ports are strictly `127.0.0.1`. No reverse proxy is trusted. Auth Compose uses the existing Mongo service/network and creates no Mongo container. Its build copies source into a separate image rather than mounting/restarting the research checkout. `.dockerignore` excludes nested env files, artifacts, dumps/backups and build output; a synthetic context test verifies exclusions.

## Dependencies

| New direct package   | Version | Reason                                                              |
| -------------------- | ------- | ------------------------------------------------------------------- |
| `argon2`             | 0.45.2  | Native Argon2id; verified on Windows and Linux Node 24.22.3         |
| `openid-client`      | 6.9.1   | Maintained code/PKCE/OIDC validation; explicit JWT signature checks |
| `cookie`             | 2.0.2   | Cookie parsing/serialization                                        |
| `nodemailer`         | 10.6.1  | Local SMTP delivery                                                 |
| `jose` (development) | 6.2.1   | Mock issuer signing keys/JWKS and identity tokens                   |

All are MIT licensed. Node 24 supports synchronous `require(ESM)` for the selected packages; both compilation and execution were tested. The existing CommonJS TypeScript resolver needs a type-only `cookie` declaration path; emitted runtime package resolution is unchanged. Express retains its original cookie dependency in its own nested directory. No unrelated package versions were upgraded. The selected npm install reports three moderate advisories in the existing Nest CLI/glob/minimatch development chain; no automatic major upgrade was applied. Resend uses built-in `fetch` and adds no SDK.

See [API](01-api.md), [development](02-development.md), [security](03-security.md), [verification/report](04-verification-report.md) and [Stage C contract](05-stage-c-contract.md).
