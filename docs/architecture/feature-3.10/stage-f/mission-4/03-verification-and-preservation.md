# Targeted verification and preservation results

> Current runtime and retirement details are superseded by the user-authorized [final consolidation](../../FINAL-CONSOLIDATION.md). Earlier snapshots/results below remain dated evidence.

**Phases 2-3 completed locally on 2026-12-01.** Existing Stage E (268 entries), Mission 2 (61 entries) and Mission 3 (11 gate tests plus the separately retained encryption test) evidence was reused. No broad regression suite or live provider flow was repeated. Mission 3's 15 user passes remain prior acceptance, not new postintegration acceptance.

| Executed check                              | Actual result                                                                                                                                 |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Canonical backend build                     | PASS: default npm run build delegates to auth TypeScript output dist-auth.                                                                    |
| Canonical frontend production build         | PASS: 309.63 kB initial raw bundle.                                                                                                           |
| Backend startup tests                       | PASS: 8 cases; zero failures/skips/cancellations/todos.                                                                                       |
| Frontend startup tests                      | PASS: 3 cases; zero failures/skips/cancellations/todos.                                                                                       |
| Affected lint/format, links and diff checks | PASS; existing frontend tooling reused without changing its active worktree.                                                                  |
| Compose validation                          | PASS: Mongo-only, auth default, auth with Mailpit profile; never applied. MongoDB service/project/external volume identical to original.      |
| Secure configuration                        | PASS: byte-identical copy, inheritance disabled, operator/SYSTEM only, Git/Docker exclusions; actual launcher --check passes without startup. |
| Native dependency                           | Existing locked Argon2 addon loads; no hash benchmark or account action. No dependency/lockfile version changes.                              |
| Existing runtime HTTP                       | Six checks PASS: frontend, backend health and proxied health 200; direct/proxied goals and proxied auth/me 401 without credentials.           |

The **11 new targeted cases** cover authenticated script/host defaults; legacy/environment/production refusal; conflicting secret/provider-test settings; missing/invalid local files; sanitized errors; executed legacy refusal; removed frontend proxy/container startup; and private build-context exclusions. Tests use synthetic settings/temp files, no persistent database/provider calls. Domain/auth/ownership application source and accepted migration code are unchanged.

## Read-only preservation window

Pinned majority snapshots: **18:12:52.093 -> 18:25:08.072 UTC, 2026-12-01**. Raw BSON/digests/catalogs remain in a new restricted ignored Mission 4 directory within the existing backend auth worktree. No recovery files moved or changed.

| Database           | Before -> after                                       | Preservation result                                                                                                                      |
| ------------------ | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Original phd_quest | 143 total / 142 research; 13 collections / 30 indexes | Every record and catalog unchanged.                                                                                                      |
| phd_quest_auth_dev | 171 total / 142 research; 21 collections / 54 indexes | Research, controls, users, credentials, identities, memberships, workspaces and catalogs unchanged; three users/two workspaces retained. |

Runtime effects only: auth_rate_limits had two new rows, two counter/update changes and two removals proven expired by captured dates and the existing TTL index. One existing session changed only lastActivityAt/idleExpiresAt/expiresAt/updatedAt. No session creation/deletion or security-field change occurred during this window. Whole-auth-database byte equality is not claimed. No research change was observed; future legitimate activity is not constrained to this historical snapshot.

Container image/start time/restart count/state/policy/mount identities match. An initial order-sensitive comparison differed only because Docker reordered a stopped frontend container's mounts; separate normalized reconciliation passed and original raw evidence is retained. No restart/recreation or Compose apply occurred. MongoDB/volume remain intact; legacy writers/Mailpit remain stopped.

Existing backend image/native frontend continue serving the accepted runtime. Canonical build/configuration success does **not** claim live canonical process handover, a rebuilt image or public deployment readiness. No permanent-user impersonation, copied session, research/account mutation, migration, rollback, restore or worktree removal occurred.

User-controlled postintegration acceptance, explicit push permission, GitHub synchronization and final Feature 3.10 closure remain **PENDING**. Later legitimate research may invalidate guarded compensation; never restore an old baseline over new work.
