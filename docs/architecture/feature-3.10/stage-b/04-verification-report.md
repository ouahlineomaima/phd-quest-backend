# Stage B implementation and acceptance report

Date: 2026-11-29, Africa/Casablanca. Scope ends at Stage B.

## A. Outcome

**READY WITH EXTERNAL VALIDATION PENDING** for separately authorized Stage C. Isolated identity, password/Google authentication, email verification/recovery, session management, explicit linking and abuse controls work without touching real research data. This is not production readiness. Live Google requires user-controlled credentials. Real Resend delivery, domains, proxy/HTTPS/Atlas/hosting capacity and research authorization remain later gates. No Stage C code was started.

## B–E. Architecture, API, policies and persistence

See [implementation](00-implementation.md), the complete [18-route API inventory](01-api.md) (17 auth routes plus health), [security policies](03-security.md) and [Stage C contract](05-stage-c-contract.md).

Five isolated auth collections cover users, separate provider credentials, opaque sessions, purpose-bound action tokens and Mongo rate buckets. Unique email/provider/token/bucket keys and TTL cleanup are created only after isolated-database/ownership checks. Mongo snapshot/majority transactions coordinate credentials, verification, revocation and linking without the research revision. Password reset/login races and concurrent token consumption are exercised against real disposable Mongo databases.

Passwords use 15–128 exact Unicode code points, a 1 KiB byte cap and matching confirmation. Argon2id is m=19456 KiB, t=2, p=1; hashing concurrency two, queue eight. Session idle/absolute lifetimes are seven/thirty days, touch interval fifteen minutes, sensitive-action recent authentication five minutes. Verification/reset/OIDC validity is 24 hours/30 minutes/10 minutes. Strict Origin + JSON + custom header + flow/session CSRF protect mutations; callbacks use the explicit OIDC protocol protections. Rate thresholds and cookie scope are documented in the linked security/API references.

## F–G. Provider and delivery results

- Mock Google: actual code exchange, PKCE, signed RS256 tokens, JWKS, issuer/audience/expiry/nonce verification, state, browser binding, replay, concurrent callbacks, cancellation, collision and explicit linking passed through `openid-client`; no simple profile-only substitution.
- Live Google: **PENDING EXTERNAL VALIDATION**, no credentials supplied, safely disabled in retained dev environment. [Exact callback/setup instructions](02-development.md#optional-real-google-validation) are provided.
- Mailpit: actual local SMTP register → verification → login → recovery → reset → old-password rejection → old-session rejection → new login → logout passed with one synthetic `.test` account. Both plaintext/HTML branding and 24-hour/30-minute action expiration text checked. No external emails sent.
- Memory adapter: isolated integration delivery and simulated-failure/resend recovery passed.
- Resend adapter: mocked HTTP request contract/sanitized failure unit test passed. No real key, external delivery or production adapter activation claimed.

## H. Verification evidence

Commands ran in the isolated worktree with Node 24.22.3. Distinct final test cases are counted once, not multiplied by repair/rerun executions.

| Check                         | Result                                                                                                                                                                                                 |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| New unit tests                | 16 passing                                                                                                                                                                                             |
| New Mongo/OIDC integration    | 27 passing leaf scenarios; Node counts 30 including three parent groups                                                                                                                                |
| Distinct auth Node total      | 46 passing including those three parent groups                                                                                                                                                         |
| Existing unit regression      | 75 distinct Node cases; initial 74 pass/one policy expectation failure, followed by focused two-case rerun passing after updating the approved production refusal expectation; no inflated retry count |
| Existing planning smoke       | Passing; validation, read-only preview, concurrent confirmation, uniqueness/readback, progress preservation and description backup/restore                                                             |
| Full backend build            | Passing (`nest build`)                                                                                                                                                                                 |
| Dedicated auth build          | Passing (`tsc -p tsconfig.auth.json`), Windows and Linux                                                                                                                                               |
| Backend quality scope lint    | Passing, including all new auth/users/email code and tests                                                                                                                                             |
| Repository format check       | Passing                                                                                                                                                                                                |
| Local SMTP smoke              | Passing, separate from in-memory tests                                                                                                                                                                 |
| Docker context sentinel build | Passing; no `.git`, node_modules, artifacts, dist, nested auth env or synthetic backup directory copied                                                                                                |
| Existing app reads            | Eight API GETs plus frontend startup/read and legacy auth-route absence passed                                                                                                                         |
| Real-data preservation        | All 13 collection fingerprints/counts and 30 indexes unchanged; revision 433 unchanged                                                                                                                 |

No frontend source changed; frontend rebuild/auth UI tests were not needed. The running frontend serves successfully. Existing research APIs were checked read-only; no real tasks, timers, XP or histories were mutated. Relevant legacy mutation smoke used an owned disposable database.

The existing unit expectation for production indexing previously called production configuration as though startup were permitted. It now asserts startup refusal and independently retains the future auto-index=false invariant. The initial registration test also intentionally exercised enough invalid inputs to exhaust its default account limit; that fixture received an explicit test-only larger registration threshold, while a separate test verifies the actual production-oriented rate enforcement and spoofed-forwarding rejection.

Local Argon2 benchmarks: five serial hash/verify samples after warmup, no user input. Windows mean hash **89 ms**, verify **83 ms**, hash samples 103/79/95/89/79 ms, verify 95/68/86/81/83 ms, observed RSS 63 MiB. Linux mean hash **105 ms**, verify **135 ms**, hash 81/138/92/130/84 ms, verify 213/69/135/77/180 ms, RSS 154 MiB. Native package 0.45.2 and Node 24.22.3 verified in Linux. Argon memory is 19 MiB per job, at most 38 MiB for two simultaneous jobs, plus process/library overhead. This shared development-machine measurement is not a user-capacity or production-memory guarantee.

Dependency audit: no advisory reported for new direct auth packages. Three moderate advisories remain in the existing development Nest CLI/glob/minimatch chain; fixing them suggests a major CLI upgrade, which was outside scope. No unrelated version upgrades were made.

## I. AUTH-B01–AUTH-B45 acceptance

| Requirement                          | Status                      | Evidence                                                                                 |
| ------------------------------------ | --------------------------- | ---------------------------------------------------------------------------------------- |
| AUTH-B01 User/identity persistence   | PASS                        | Real Mongo registration and Google creation; separate credential records                 |
| AUTH-B02 Normalized email uniqueness | PASS                        | Canonicalization unit test; concurrent duplicate registration/index assertion            |
| AUTH-B03 Password policy             | PASS                        | Unicode/space/confirmation/boundary unit and invalid DTO integration                     |
| AUTH-B04 Argon2id and benchmark      | PASS                        | Native hash/verify/rehash/concurrency tests; Windows/Linux measurements above            |
| AUTH-B05 Transactional registration  | PASS                        | Concurrent duplicate requests yield one user/identity; failure/resend recovery           |
| AUTH-B06 Verified password login     | PASS                        | Mongo integration and actual Mailpit flow                                                |
| AUTH-B07 Pending/disabled denied     | PASS                        | Valid-proof pending response, no session; disabled login/session rejection               |
| AUTH-B08 Single-use verification     | PASS                        | Supersession, expiry, purpose rejection, replay and concurrent winner                    |
| AUTH-B09 Single-use recovery         | PASS                        | Expiry, wrong purpose, concurrent reset/reuse checks                                     |
| AUTH-B10 Reset revokes sessions      | PASS                        | Multiple-device/credential-epoch race integration and SMTP smoke                         |
| AUTH-B11 Secure opaque tokens        | PASS                        | 32-byte generation/format/uniqueness unit checks and issued cookie                       |
| AUTH-B12 No persisted raw session    | PASS                        | Persisted digest equals SHA-256(cookie), raw absent; safe API JSON                       |
| AUTH-B13 Seven-day idle              | PASS                        | Controlled-clock expiry and conditional touch/revival rejection                          |
| AUTH-B14 Thirty-day absolute         | PASS                        | Clock moved beyond absolute with future idle still denied                                |
| AUTH-B15 Current logout              | PASS                        | Cookie clearing, server denial and safe retry                                            |
| AUTH-B16 All logout                  | PASS                        | Both device sessions denied; other-user isolation checked                                |
| AUTH-B17 Multiple devices            | PASS                        | Two simultaneous sessions and safe list/revoke                                           |
| AUTH-B18 Trusted identity            | PASS                        | Server cookie resolution, frozen context/user, no workspace or client-header bypass      |
| AUTH-B19 Google flow                 | PASS                        | Actual mock discovery/code/PKCE/JWT/JWKS path and session result                         |
| AUTH-B20 State/nonce/callback        | PASS                        | Invalid state/nonce/browser, expiry/cancellation/replay tests                            |
| AUTH-B21 Stable subject              | PASS                        | Existing subject with changed email resolves original account                            |
| AUTH-B22 No email auto-link          | PASS                        | Password-account email collision returns 409 without mutation                            |
| AUTH-B23 Secure explicit link        | PASS                        | Recent/live initiating session bound; foreign identity rejected                          |
| AUTH-B24 Mock-provider tests         | PASS                        | All seven OIDC integration scenarios including invalid signatures pass                   |
| AUTH-B25 Live Google                 | PENDING EXTERNAL VALIDATION | No user OAuth credentials; setup guide and disabled-state check supplied                 |
| AUTH-B26 Mailpit local               | PASS                        | Actual SMTP API smoke, not a memory-only assertion                                       |
| AUTH-B27 Memory adapter              | PASS                        | Unit + integration delivery and simulated failure recovery                               |
| AUTH-B28 Resend adapter              | PASS                        | Mocked request/error unit test; real delivery deliberately not claimed                   |
| AUTH-B29 Templates/action links      | PASS                        | HTML escaping/branding/expiry tests; trusted fragment links and guide                    |
| AUTH-B30 CSRF                        | PASS                        | Origin/header/JSON/CSRF rejection integration; session/flow cookie policies              |
| AUTH-B31 Abuse controls              | PASS                        | Atomic persisted bucket tests, account/source limits, spoofed forwarding denial          |
| AUTH-B32 Bounded resources           | PASS                        | Body 8 KiB rejection; concurrency two/queue eight/saturation test and benchmark          |
| AUTH-B33 Sensitive fields            | PASS                        | DTO/record serialization checks, sanitized errors, inspected dev event logs              |
| AUTH-B34 No TTL dependency           | PASS                        | Controlled expiry rejected while expired token record still exists                       |
| AUTH-B35 Production refused          | PASS                        | Config rejection and both actual process-entrypoint refusal tests                        |
| AUTH-B36 No research in auth mode    | PASS                        | Research route GETs return 404; auth-only composition reviewed                           |
| AUTH-B37 Existing app usable         | PASS                        | Healthy original containers, eight GET checks, frontend 200                              |
| AUTH-B38 Real DB unchanged           | PASS                        | All 13 count/fingerprint comparisons match; no auth collections                          |
| AUTH-B39 Real indexes unchanged      | PASS                        | All 30 definitions match                                                                 |
| AUTH-B40 Research behavior unchanged | PASS                        | Existing unit/planning regressions, read checks and revision/ledger/history fingerprints |
| AUTH-B41 No workspaces/memberships   | PASS                        | Source/diff inventory; isolated collection allowlist                                     |
| AUTH-B42 No migration                | PASS                        | No research schema/query changes; exact before/after preservation                        |
| AUTH-B43 No frontend auth UI         | PASS                        | Frontend Git tree unchanged                                                              |
| AUTH-B44 No deployment               | PASS                        | Loopback local containers only; production refused                                       |
| AUTH-B45 No GitHub push              | PASS                        | Local branch commits only; no push/fetch publication operation                           |

## J. Real-data preservation and cleanup

Fresh baseline: `2026-11-29T00:46:32.422Z`. Final comparison: `2026-11-29T01:50:58.295Z`. Snapshot reads used Mongo transactions; sorted full-record SHA-256 fingerprints and index definitions were saved as metadata-only temporary files outside Git. No research contents/backups were exported into this branch or reported.

All **134 root records**, across **13 collections**, match exactly. Collections include application control, achievements, daily activity, focus sessions, goals, research skills, roadmap levels, skill categories/state, meetings/supervisors, weekly plans and XP transactions. Every collection count/fingerprint and its indexes match. Total index count remains **30**. Operational revision remains **433**. The full-record checks include historical XP, focus history and research associations. No concurrent user changes obscured this comparison. No authentication collections/indexes were added to `phd_quest`.

Disposable UUID auth databases and the owned planning smoke database are cleaned with exact ownership checks. The mock issuer and test application processes close after tests. The temporary auth-build container is removed after Linux validation; the isolated dependency cache is not a research volume. Retained services are the original frontend `4200`, backend `3000`, Mongo `27017`, plus auth API `3100`, Mailpit UI `8025`/SMTP `1025`, all intended host loopback bindings. Auth dev data is retained in `phd_quest_auth_dev`; real data remains in `phd_quest`.

## K. Stage A findings

A-01 and A-10 are partially addressed for the isolated identity surface. A-17's context exclusion configuration/synthetic test is fixed on this branch, without certifying old images or publishing anything. All research ownership, joins, indexing, revision scoping, timer ownership, backup isolation and migration findings remain open for C–F. A-02 remains a critical public-release gate. Actual proxy, provider, hosting, sender and operational recovery validation is still pending. See the evidence update in the [findings register](../10-findings-and-open-decisions.md).

## L–M. Manual guide and documentation

[Development/startup/API/Mailpit/Google steps](02-development.md). Documentation paths under `docs/architecture/feature-3.10/stage-b/`: `00-implementation.md`, `01-api.md`, `02-development.md`, `03-security.md`, this `04-verification-report.md`, `05-stage-c-contract.md`. Stage A's findings register is updated conservatively. No extensive existing architecture rewrite was performed.

## N. Git handoff

Implementation commit: `4882880`; Resend configuration hardening: `1e6ed13` on local `feat/auth-stage-b`; documentation is a separate following local commit, reported in the final handoff. At delivery the auth worktree is clean and has no upstream branch: after the three local Stage B commits it is ahead three of local backend main and ahead four of locally known origin/main (behind zero). Backend canonical main stays `99bc64d`, clean, ahead one of locally known origin/main. Frontend stays main `f6c800c`, clean, ahead/behind 0/0. Nothing is pushed. The extra worktree retains implementation without restarting the watched research checkout.

## O–P. Remaining gates and Stage C readiness

**READY WITH EXTERNAL VALIDATION PENDING.** No unresolved architectural decision blocks isolated Stage C design after Stage B acceptance. Live Google credentials and tests are still required before public release. Future owned-domain/Resend/proxy/hosting/retention and designated real-data ownership decisions retain their original later-stage gates. Identity unlinking, account merging, frontend onboarding/authentication and any workspace/research integration are intentionally deferred. Stop here for explicit Stage B acceptance.
