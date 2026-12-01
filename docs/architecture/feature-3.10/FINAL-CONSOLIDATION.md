# Feature 3.10 - Final local consolidation

The user accepted the existing authenticated application and explicitly authorized canonical runtime handover, restored ports and safe retirement. This instruction supersedes the earlier Mission 4 no-handover/no-removal boundaries. No new migration, database rename, provider-secret rotation or research/account cleanup is authorized or performed.

## Canonical runtime

| Component    | Actual configuration                                                                                                                     |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Frontend     | Native Angular process, original `phd-quest-frontend`, http://localhost:4200                                                             |
| Backend      | Native authenticated Node process, original `phd-quest-backend`, http://127.0.0.1:3000/api                                               |
| Proxy/origin | `proxy.auth.cjs` -> loopback 3000, Origin preserved; exact allowed/public origin http://localhost:4200                                   |
| Database     | Existing `phd_quest_auth_dev`; no migration, rename, reset or restore                                                                    |
| MongoDB      | Existing container, rs0 and external `phd-quest_mongo_data` volume                                                                       |
| Tooling      | Node 24 retained under canonical backend `.artifacts/tools`; canonical locked dependencies installed, no active auth-worktree references |

The replacement was built and checked before stopping the old 4300/3100 runtime. Legacy unauthenticated entrypoints remain refused; Compose is Mongo-only by default, with optional authenticated backend 3000 and Mailpit opt-in. Do not start a Docker API beside the running native API. Private runtime PID/log records are canonical ignored artifacts; no temporary worktree supplies live code, dependencies or configuration.

## Verification and preservation

Each affected application production build ran once. **12 focused startup cases passed: nine backend and three frontend**, zero failures/skips/cancellations/todos. Coverage includes canonical port/origin, auth-test refusal of port 3000, email-link generation, legacy refusal and frontend proxy/tooling boundaries. Scoped lint/format and three Compose configurations pass without Compose apply. No broad regression suite or live provider tests repeated.

Posthandover checks: frontend/direct/proxied health 200, anonymous protected APIs 401, untrusted auth mutation 403. No copied sessions or permanent-user impersonation. Successful live login/provider checks at the new origin remain user-controlled final verification.

Fresh majority snapshots **2026-12-01 19:35:16.512 -> 19:48:18.803 UTC** preserve all **145 current authenticated research records**, all three stored users/two workspaces, credentials, identities, memberships, controls, history and catalogs. This includes legitimate activity after the original 142-record migration. Original `phd_quest` remains unchanged: 143 total records/142 research, 13 collections/30 indexes. Authenticated database retains 21 collections/54 indexes.

Only normal runtime effects differed: two rate counters updated, two rate rows expired with captured TTL proof, and one existing session renewed activity/expiry/update timestamps. No research/security-field change or session creation/deletion occurred within this comparison. Later legitimate activity is allowed; counts and migration revision are historical evidence, not a frozen live-state invariant. Guarded compensation may be ineligible after later work; never restore an old snapshot over it.

Canonical ignored `.env.auth` retains its restricted operator/SYSTEM ACL and every provider/key value. Only port/public-origin/allowed-origin/Google callback fields changed, with original bytes preserved privately. Future email verification/recovery links use http://localhost:4200. Existing issued links may still contain 4300; use the new port or request a fresh action through the UI without changing account identity.

## Retirement and recovery

Retirement completed: both original temporary directories are absent and Git lists only the two canonical checkouts. Ordinary git worktree remove was used without force. All 47,974 tracked/ignored files and empty directories, configuration, recovery keys/backups, signed evidence and dependencies were verified against independently decrypted/extracted encrypted archives before removal. Current verification and relocation records stay in canonical ignored protected storage, with archive keys stored separately. Original signed bytes/path strings are historical evidence and are never rewritten or re-signed to pretend old approvals remain current. Future operator use requires the relocation map and fresh authorization/guard validation.

`D:\PhD\recovery` remains untouched. Local-only recovery is the explicitly accepted exception; no off-host verification claimed. The earlier Docker/Mailpit exception remains accepted without exact affected-email preservation claims or further investigation. Browser/accessibility coverage limits remain disclosed; public deployment is deferred to Feature 3.12.

Preservation root: `D:/PhD/phd-quest/phd-quest-backend/.artifacts/final-consolidation-fae8a949414442d4bc0e7e57cac77d61`. Separate envelope-key directory: `D:/PhD/phd-quest/phd-quest-backend/.artifacts/retirement-keys-7d7faf4d0abc42b38f13dddb19414422`. The protected `worktree-relocation-map.private.ejson` maps original paths to the backend-preserved/frontend-preserved copies. Do not clean these ignored recovery locations. Original research-recovery keys are retained within the backend preserved copy; no key values are published.

Relocated backup verification passed all 41 retained checksums, unchanged proof/preview/receipt signatures and live database/cluster/control identity checks. Later workspace activity is already observed; old migration/rollback approvals are not reusable. Four stopped obsolete app/Mailpit containers were removed normally only after their complete filesystems, configuration and logs were preserved with verified encrypted exports. No Docker volume was removed; MongoDB remains healthy. The stale local legacy dist/main.js entrypoint was preserved privately and replaced with immediate refusal before database access.

Final read-only confirmation at **2026-12-01 20:21:19.014 UTC** still preserves all research, source records, protected accounts/credentials/identities/memberships/workspaces and catalogs. Auth totals 172 -> 168 are explained by four proven expired rate rows; one existing session renewed only activity/expiry/update timestamps. Canonical PIDs remain unchanged and retired ports 4300/3100 are closed. There is no live canonical dependency on either removed worktree.

Implementation commits: backend `d695d55`, frontend `2b58cbe`. The final documentation commit/outgoing counts are reported in delivery. Historical published contact/author information remains disclosed; current report redaction is retained.

## Google Console and final gate

The user chose to update Google Cloud Console **after** local consolidation. In the existing OAuth web client, save:

- Authorized JavaScript origin: `http://localhost:4200`.
- Authorized redirect URI: `http://localhost:4200/api/auth/google/callback`.
- Login and explicit identity linking share this callback. Keep old entries until new-origin Google verification succeeds, then retire them manually if desired.

No provider key/client was replaced and no live Google/Resend test automated. The pending manual gate above was subsequently resolved by the user's final runtime acceptance on 2026-12-01. This records the user's validation, without claiming an independent Google Console inspection or new provider test.

## Final user acceptance — Feature 3.10 closed locally

The Feature 3.11 authorization explicitly accepts Feature 3.10 and its five passed final runtime checks:

| Final runtime check                                                                | Result                |
| ---------------------------------------------------------------------------------- | --------------------- |
| Permanent-account login, dashboard and preserved research history                  | PASS — user validated |
| Weekly plans, goals, roadmap, skills, supervisors and focus navigation             | PASS — user validated |
| Logout/login continuity                                                            | PASS — user validated |
| Second Google account and independent workspace, without original-account research | PASS — user validated |
| Logout from the second account and return to the permanent account                 | PASS — user validated |

The canonical daily application remains http://localhost:4200 with the authenticated backend on port 3000. Existing preservation, recovery and automated-check evidence above is reused; no new database inspection, research mutation, provider test or regression suite was needed for documentation closure. Local-only recovery (no off-host verification), the accepted Docker/Mailpit exception without exact affected-email preservation, historical contact information and browser/accessibility coverage limits remain disclosed.

**Feature 3.10 is officially accepted and closed locally.** GitHub synchronization is explicitly deferred until Feature 3.11 acceptance; no push is claimed. Feature 3.11 is authorized separately. Public deployment remains deferred to Feature 3.12. Later legitimate research activity can change the historical migration baseline and invalidate guarded compensation eligibility; recovery artifacts and the protected original database must remain preserved.
