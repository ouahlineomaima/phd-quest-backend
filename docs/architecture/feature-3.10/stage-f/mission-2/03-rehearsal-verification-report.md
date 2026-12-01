# Retained-backup rehearsal and preservation evidence

## Recovery inputs and complete copy

The approved Mission 1 recovery root remains retained outside Git. Its checksum manifest SHA-256 is `2c7ec00fab3333e94971c2e8cc8c0c647d601f2ad522588ab1db163fda05cb29`. Every fixture verifies all **84 retained file checksums** before using either backup. Both originals are restored into new proof-owned UUID namespaces; no restore targets `phd_quest` or `phd_quest_auth_dev`.

Restore verifies **143 source records/13 collections/30 indexes** and **33 destination records/21 collections/54 indexes**, totaling **176 records and 84 index definitions**. Original options/index definitions, document IDs and BSON bytes match; recreated collection UUIDs are expected. TTL definitions are retained. Already-expired copied security records are left to MongoDB's native TTL cleanup before the signed baseline, without changing TTL settings or exercising the copied credentials.

Successful migration copies all **142 research records**: 67 workspace-only and 75 user/workspace records. Legacy control stays in the source; destination control is transformed in place. Full server-read BSON comparisons cover all original fields and added scope, plus graph and domain projections. Strict verification compares unaffected destination research/control/auth collections against the preview baseline. All original account/credential/identity/workspace/membership records in this complete-copy rehearsal remain unchanged by migration. No HTTP application or provider is run against the copied personal authentication records.

The final complete **11-command CLI lifecycle** passed: create, restore, preview, confirm, execute, verify, status, execute replay, rollback, rolled-back status and cleanup. After native expiry settled, its destination baseline held **23 records**; migration added exactly 142 for **165 destination records**, retaining the existing control row. Replay added none; compensation removed only imported effects and retained the signed rollback receipt/revision. Initial raw restore still verified all original 33 destination records; the smaller execution baseline reflects ordinary provable expiry in the isolated copy, not missing backup data.

Five additional focused mapping checks cover populated synthetic meeting/action/document references and skill evidence/proficiency history (the real meeting collection is empty), precision-sensitive BSON values, cross-week task identity, conservative historical checkpoint generations and ordered compound-index identity. No real research record was invented or modified to create these fixtures.

Baseline domain values are 45 tasks (34 completed), 20 goals, 13 roadmap levels including preparation camp, 24 skills, six categories, one supervisor, no meetings, 17 stopped/applied focus sessions, 145 XP/34 receipts, 16 activity dates and six unlocked achievements. Reused domain calculations verify linked-goal/checkpoint progress, manual states, skills/history, focus receipt data and streak equivalence at the same clock/date. Migration does not fabricate activity or change completion/unlocking rules.

## Private evidence and reproduction

Mission 2 evidence root:

`D:\PhD\phd-quest\phd-quest-auth-stage-b\.artifacts\stage-f-m2-rehearsal-ec7beda6497443189ed615b9c2eef8e8`

It retains proof files, restore results, signed successful rehearsal previews/confirmations/results, read-only persistent preview evidence, final test reports, persistent before/after snapshots and private screenshots. Personal identifiers/credentials/content remain there. Reproduction uses the existing Node 24 runtime and environment/commands in the [runbook](06-mission-3-execution-runbook.md#mission-2-reproduction). Initial development iterations exposed fixture TTL timing, synthetic-clock timestamp alignment and marker allowlist integration; these were corrected without relaxing application behavior or stale-preview checks. Final acceptance uses the retained passing reports, not superseded development failures.

## Fresh persistent preservation

The pre-rehearsal pinned baseline was captured **2026-12-01 12:50:28.879 UTC**: source 143 records/13 collections and destination 29 records/21 collections. This is a fresh Mission 2 baseline, not the earlier 33-record recovery snapshot. No real provider action, account mutation, service interruption or migration write was initiated by this mission.

Final retained persistent snapshot: **2026-12-01 13:28:52.250 UTC**, source 143 records and destination 29. Every source record and all source/destination collection/index definitions remain unchanged; source revision is 468. Account, credentials, provider identities, workspaces/memberships, tokens, development marker and scoped control/initialization remain unchanged, including destination revision 2 and empty research.

The running authenticated service produced two session touches limited to `lastActivityAt`, `idleExpiresAt`, `expiresAt` and `updatedAt`; credential/CSRF/token/revocation/absolute-expiry fields stayed unchanged. Six rate-limit rows disappeared with captured `expiresAt` no later than the final snapshot under their original TTL index, and six new valid rate windows appeared. No unexplained missing record or protected mutation was found. These are concurrent runtime effects, not CLI account changes or proof of a particular user's manual action. Request/actor attribution was not collected. Matching 29-record totals do not mean exact full-auth-database preservation.

Catalogs, per-record fingerprints and field-level deltas are retained privately. Exact full-auth-database equality is not inferred from matching counts. Concurrent live runtime/user activity and provable expiry are reported separately from CLI effects. The accepted Stage E Docker/Mailpit exception was not investigated or relabeled.

All **14 recorded Mission 2 pairs** (28 databases, including development iterations) are absent after proof-owned cleanup. No unrelated namespace or persistent volume was removed. Initial/final container inspection shows existing auth backend/MongoDB healthy/running and original apps/Mailpit stopped; no service start/stop/rebuild/recreate command was issued against those services. Only owned failed test processes were closed during fixture development.

Final evidence sealing reread **56 file checksums**; checksum-list SHA-256 is `db877c9fe3d3032a10dd38f8a3181b8c8ea8fcda7923a83f5a13812c60d171fe`. The initial seal is retained rather than overwritten. `final-quality-and-identity.private.ejson` records the final 61-entry aggregate, quality results and all 18 implementation/configuration file hashes bound to commit `fd3100e`; the earlier acceptance record is retained as historical evidence. All **58 filesystem items** had access rules limited to the operator and SYSTEM. These remain restricted local artifacts, not an encrypted off-host disaster-recovery copy.
