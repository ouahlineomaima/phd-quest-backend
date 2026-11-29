# Stage C verification and handoff

Date: 2026-11-29. Stage C only, following explicit Stage A/B approval.

## A. Outcome

**READY WITH EXTERNAL VALIDATION PENDING** for separately approved Stage D. Personal workspace/membership persistence, verified-user provisioning, current-workspace resolution and explicit static permissions are implemented and tested. No research authorization integration, ownership migration, frontend changes, collaboration or production access is included. Live Google and actual Resend validation remain pending from Stage B; no credentials or external service configuration were introduced.

## B. Architecture and persistence

One `src/modules/workspaces/workspaces.module.ts` owns both responsibilities. Principal files are `persistence/models/workspace.model.ts`, `persistence/repositories/workspaces.repository.ts`, `business/services/workspaces.service.ts`, `business/permissions.ts` and `api/{contracts,controllers,decorators,dtos,guards}/` within that module.

Exactly two collections: `workspaces`, `workspace_memberships`. Five indexes including two `_id` indexes: partial unique personal `createdBy`, unique workspace/user membership pair, user membership lookup. Existing isolated-database/ownership checks precede explicit DDL; automatic DDL remains disabled. Existing auth index definitions are unchanged.

Provisioning runs in the caller's active Mongo transaction, uses the existing per-user authentication fence and unique indexes, and opens no nested transaction. Email activation and session issuance are the two hooks. Eligible Google creation already issues its session inside the account/identity transaction, so its workspace/membership joins the same commit. Pending Google accounts wait for local verification. Old verified synthetic users provision on successful login; startup and GET do not migrate them. Existing inconsistent membership denies access and is never repaired. Reset/linking preserve identity and status. See [implementation](00-implementation.md).

## C. Authorization and Stage D contract

The catalog contains 38 explicit domain permissions, with a separate immutable OWNER allowlist. Only active OWNER membership of the authenticated user's PERSONAL workspace operates. Reserved types/roles and unknown permissions deny. Guard order is auth → fresh workspace/membership → all required permissions → controller. Missing/invalid permission metadata fails closed. Trusted context is immutable and server-derived, outside the session record. No user/workspace/role/permission selector from a client can override it.

Only `GET /api/workspaces/current` is added, requiring `WORKSPACE_READ`; it returns `{id,name,type,role}` with existing sanitized errors/no-store behavior. It never provisions or writes workspace/membership state. Existing auth session-touch/rate behavior is retained. [Full permission mapping, errors and Stage D integration contract](01-authorization-contract.md). Stage D must add scoped research predicates and transactional authorization/revocation coordination; those are not implemented here.

## D. Checks and acceptance

Final combined command, after successful backend and dedicated auth builds:

```powershell
$env:AUTH_TEST_MONGODB_URI='mongodb://127.0.0.1:27017/phd_quest_auth_test?directConnection=true'
node --test test/workspaces/unit.test.cjs test/workspaces/integration.test.cjs test/auth/unit.test.cjs test/auth/integration.test.cjs
```

| Check                                    | Result                                                                                                                                            |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| New workspace unit tests                 | **8 passed**                                                                                                                                      |
| New workspace Mongo/OIDC scenarios       | **18 leaf scenarios passed**; Node reports 21 including three parent groups                                                                       |
| Existing Stage B unit regressions        | **16 passed**                                                                                                                                     |
| Existing Stage B integration regressions | **27 leaf scenarios passed**; Node reports 30 including three parent groups                                                                       |
| Final combined Node report               | **75 passed, 0 failed**, including six parent groups; 69 leaf tests, no rerun inflation                                                           |
| Backend build                            | PASS: `nest build`                                                                                                                                |
| Dedicated auth build                     | PASS: `tsc -p tsconfig.auth.json`, host and retained Linux image                                                                                  |
| Lint                                     | PASS: entire configured quality scope, including workspace code/tests                                                                             |
| Formatting                               | PASS: configured repository scope and new documentation                                                                                           |
| Isolated service refresh                 | PASS: rebuilt/recreated only existing auth-backend, `--no-deps --no-build` at recreation                                                          |
| Runtime isolation/read smoke             | Auth health 200; unauthenticated workspace 401; research route on auth 404; workspace route on legacy 404; original health/dashboard/frontend 200 |

The Stage B suite ran once after the final functional implementation; its only expectation change adds the two approved domain collections to its existing no-research-collections assertion. Existing password, email, reset/session invalidation, cookie/CSRF/rate limits, production refusal and actual mock OIDC/signature/linking checks all pass. No frontend build, live provider validation, hash rebenchmark or unrelated regression expansion was performed.

Concurrency uses actual Mongo transactions: six simultaneous trusted provisioners and three simultaneous password logins yield one workspace/membership. Failure injection at membership insertion proves password activation/token/workspace rollback and Google user/identity/workspace rollback. Two authenticated accounts with identical display names resolve distinct workspaces. Corrupted missing/inactive/foreign/conflicting memberships, all reserved roles and SHARED records deny; repeated GET preserves full workspace/member snapshots, even with a bounded auth session touch. Recovery/linking retain inactive membership without elevation. A test-only login limit override allows repeated deliberately corrupted-state checks without changing runtime defaults.

### WS-C01–WS-C30

| Requirement                               | Status | Concrete evidence                                                                                                   |
| ----------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------- |
| WS-C01 Exactly two collections            | PASS   | Disposable DB collection allowlist assertion; dev DB metadata shows only the two additions                          |
| WS-C02 Personal uniqueness                | PASS   | Real Mongo duplicate personal insert rejected; partial index inspected                                              |
| WS-C03 Membership uniqueness              | PASS   | Duplicate workspace/user pair rejected by Mongo                                                                     |
| WS-C04 Research schemas/indexes unchanged | PASS   | Source diff restricted to auth/workspaces; all 30 real indexes identical                                            |
| WS-C05 Verified password provisioning     | PASS   | Pending count zero; email verification creates exactly one OWNER pair                                               |
| WS-C06 Eligible Google provisioning       | PASS   | Real mock code/JWT/JWKS path creates pair and reuses it on repeat login                                             |
| WS-C07 Pending/disabled denied            | PASS   | Direct transaction service checks and API pending/disabled tests                                                    |
| WS-C08 Atomic workspace/member            | PASS   | Member insertion fault leaves no partial workspace                                                                  |
| WS-C09 Atomic activation/provisioning     | PASS   | Same fault restores pending status, null verification timestamp and unused action token                             |
| WS-C10 Concurrent idempotency             | PASS   | Six provisioners/three logins produce one pair; unique indexes enforced                                             |
| WS-C11 Old synthetic compatibility        | PASS   | Raw eligible pre-workspace fixture gains pair only on correct login                                                 |
| WS-C12 Approved names                     | PASS   | Unicode API name, 110-unit schema boundary, repeat login does not rename                                            |
| WS-C13 Reset/link preserve identity       | PASS   | Full workspace/member snapshots unchanged, including inactive state                                                 |
| WS-C14 No silent repair                   | PASS   | Missing, inactive, reserved, foreign and conflicting membership tests deny GET/login without writes or new sessions |
| WS-C15 Trusted context                    | PASS   | Server symbol, frozen context/permissions/DTO; guard and read-resolution unit tests                                 |
| WS-C16 Active personal OWNER only         | PASS   | Reserved role/type/inactive integration matrix and explicit policy tests                                            |
| WS-C17 Static explicit grants             | PASS   | Catalog/allowlist immutability and non-owner/unknown denial unit tests                                              |
| WS-C18 Invalid/missing permissions        | PASS   | Direct guard tests: absent, empty, malformed, duplicate, unknown and AND combinations                               |
| WS-C19 Client identity cannot override    | PASS   | Forged user/workspace/role/permission headers/query still return own workspace; no symbol spoofing                  |
| WS-C20 Safe current endpoint              | PASS   | Exact four-field response asserted through real HTTP guard chain                                                    |
| WS-C21 Independent users isolated         | PASS   | Distinct IDs; foreign selector cannot change A's context; conflicting foreign membership denies both                |
| WS-C22 Read does not provision/write      | PASS   | Full workspace/member snapshots before/after GET; missing workspace remains absent until login                      |
| WS-C23 Stage B regressions                | PASS   | All 46 Node cases (43 leaves plus three parents) pass in final combined run                                         |
| WS-C24 Real data preserved                | PASS   | All 13 counts/full-record fingerprints and 30 index definitions match, revision 433                                 |
| WS-C25 Original app usable                | PASS   | Original frontend, health/dashboard reads pass; original containers retain IDs/start times                          |
| WS-C26 No new repo/branch/worktree/infra  | PASS   | Same registered worktree/branch; unchanged Compose service definitions; only existing auth service rebuilt          |
| WS-C27 No research init/migration         | PASS   | Test DB contains only identity/workspace collections, no research revision; real fingerprints unchanged             |
| WS-C28 No frontend changes                | PASS   | Frontend main `f6c800c`, clean, locally known 0/0                                                                   |
| WS-C29 Isolation/production refusal       | PASS   | Mock-only isolated composition; live read isolation and Stage B process-entrypoint refusal tests                    |
| WS-C30 No D/deploy/merge/push             | PASS   | Local-only commits, main checkouts unchanged; source/diff scope excludes research integration                       |

All 30 requirements PASS based on executed checks or inspected scope evidence, not implementation presence alone.

## E. Data preservation and cleanup

Fresh real DB baseline: **2026-11-29T02:11:39.523Z**. Final comparison: **2026-11-29T02:31:56.237Z**. These are UTC observation timestamps. Read-only snapshot transactions hash sorted complete records; temporary evidence files contain only metadata/fingerprints/index definitions, never research contents or backups.

`phd_quest` remains **13 collections, 134 root records, 30 indexes, revision 433**. Every collection count, full-record SHA-256 fingerprint and index definition matches. Historical XP, activity, focus records and research associations are included in those fingerprints. No concurrent user activity obscured comparison; no auth/workspace collection or index was added to research. No export, restore, reset, ownership assignment or migration occurred.

The existing `phd_quest_auth_dev` is retained. Its one existing user/identity is unchanged byte-for-byte at the record-fingerprint level, and all five existing auth collections retain their index definitions. On refreshed startup, `workspaces` and `workspace_memberships` are both empty: no startup bulk provisioning. Five new workspace indexes (including the two `_id`s) are present. Token/session/rate TTL cleanup remains normal auth lifecycle behavior.

Owned UUID test databases use the unchanged Stage B reservation/ownership/cleanup boundaries. Final inspection found **zero** `phd_quest_auth_test_<32hex>` databases. Test apps and loopback mock issuers closed; no additional persistent database/container/service was introduced.

## F. Runtime and Git

Implementation directory: `D:\PhD\phd-quest\phd-quest-auth-stage-b`, existing branch `feat/auth-stage-b`, original approved HEAD `f2f197e`. Implementation commit: `6734668`; following documentation commit hash is in the final handoff. At completion the worktree is clean, with no upstream, five commits ahead of local backend main and six ahead of locally known origin/main (behind zero), including Stage B and these two Stage C commits. Nothing is pushed or merged; no branch/worktree/repository was created or renamed.

Canonical backend remains main `99bc64d`, clean, locally known ahead one/behind zero. Frontend remains main `f6c800c`, clean, 0/0. Neither checkout was modified. Original research backend/frontend/Mongo retain container IDs beginning `5b93ecb904c0` / `5b4779b11ada` / `09faea062100` and their original 2026-11-28 start times.

| Existing retained service           | Host loopback port(s) | State                                        |
| ----------------------------------- | --------------------- | -------------------------------------------- |
| Research frontend                   | 4200                  | Healthy                                      |
| Research backend                    | 3000                  | Healthy                                      |
| Existing Mongo replica set / volume | 27017                 | Healthy; preserved                           |
| Existing auth backend               | 3100                  | Healthy; Stage C image, same API environment |
| Existing Mailpit                    | 8025 UI / 1025 SMTP   | Healthy; not restarted                       |

No new npm dependency or lockfile update. The existing auth Compose file, Mongo service, volume, network and Mailpit configuration are unchanged.

## G–H. Documentation, limitations and readiness

New documents: `docs/architecture/feature-3.10/stage-c/00-implementation.md`, `01-authorization-contract.md`, this `02-verification-report.md`. The Stage A findings register records bounded A-01/A-13/A-14 progress; research ownership/query/revision/timer/backup/migration findings remain open. Stage A/B documents were not broadly rewritten.

**READY WITH EXTERNAL VALIDATION PENDING.** No unresolved architectural decision blocks Stage D after explicit Stage C acceptance. Live Google and real Resend remain external pre-release gates. Research endpoint authorization, query/index/revision scoping, timer ownership, backup isolation, frontend integration and approved real-data migration remain later-stage work. Collaboration/role management/workspace editing/switching are disabled. Production still fails closed. Stop at Stage C; Stage D has not started.
