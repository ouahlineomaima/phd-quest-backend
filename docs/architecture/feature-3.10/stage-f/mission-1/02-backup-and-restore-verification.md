# Backup consistency method and verification

This method was selected and recorded in this file before taking recovery backups. The execution results below complete that plan. Mission 1 permits recovery backups and isolated restore verification, not migration implementation or writes to persistent research/auth data.

## Consistency mechanism

Use the already installed Node MongoDB driver against the existing replica set. One `ClientSession({snapshot:true})` reads **both persistent databases**. The driver pins the first majority-committed `atClusterTime` and attaches it to every subsequent collection read in that session. Record the returned BSON timestamp, capture interval and raw document fingerprints. This is an online point-in-time logical snapshot; ordinary application writes can continue. No application stop, fsync lock, timer action, TTL setting change or maintenance window is required for this backup.

The driver snapshot behavior is specified by [MongoDB's snapshot-session specification](https://specifications.readthedocs.io/en/latest/sessions/snapshot-sessions/) and supported by [snapshot read concern](https://www.mongodb.com/docs/manual/reference/read-concern-snapshot/). The installed driver capability was verified in the fresh inventory; all collection reads share one recorded snapshot timestamp.

Catalog commands are outside that snapshot session because snapshot read concern does not support them. Capture complete collection options/info and index definitions immediately before and after the data read; refuse any catalog difference or unsupported collection type. The observed collections are ordinary collections with empty options. Retain infrastructure collection UUIDs in the private catalog; isolated restore necessarily creates different collection UUIDs while preserving all document identifiers. This method requires stable DDL for the brief capture interval; catalog drift is a failed attempt, never a mixed backup. Normal supported research writes do not alter the catalog.

Native tools are present, but a full `mongodump --oplog`/`mongorestore --oplogReplay` workflow cannot safely rename namespaces for this same-instance isolated verification: [the native restore implementation rejects oplog replay with namespace renaming](https://github.com/mongodb/mongo-tools/blob/master/mongorestore/mongorestore.go). No new server/container/dependency is introduced to work around that restriction. The private backup/restore helper is recovery-only and has no real-workspace migration write path.

## Artifact and access policy

Store concatenated raw BSON per collection, complete catalogs, per-record/collection SHA-256 fingerprints, timestamps and manifests in a new backend `.artifacts/stage-f-m1-recovery-*` directory. Git and Docker ignore this directory. Its protected Windows ACL grants only the user's Windows account and SYSTEM; inherited broad access is removed before writing artifacts. Authentication records, tokens, immutable account/workspace IDs and private research never enter Git, console output or reports. Private destination confirmation and restore ownership proofs stay there too. Reports contain aggregate metadata only.

Retain verified artifacts and checksums. These are logical database backups, not disk/volume images or off-host disaster protection. Existing configuration/encryption/rate keys remain separate prerequisites; do not print or rotate them. An encrypted off-host copy and access to required configuration are recommended before a later real migration; neither is falsely claimed here.

## Isolated restore plan

Generate two new `phd_quest_f1_restore_<UUID>_{src,dst}` databases. Require absence before creation and create a private random ownership proof. Only registered temporary names with matching proof may receive data or be dropped. Never target either persistent database. Recreate original collection options and index definitions, then restore BSON values without Mongoose defaults, timestamps, application startup, ID remapping or ownership assignment.

Create indexes on empty temporary collections first. Insert and verify one restored database at a time inside a transaction, then commit with majority write concern. Raw server-read BSON fingerprints must match the backup byte-for-byte; this verifies BSON types, field order, root/embedded IDs, dates, receipt data and relationships. Verification before commit prevents TTL indexes from deleting uncommitted snapshot records during the comparison; TTL is not disabled globally or on persistent indexes. Document any later provable TTL expiry rather than recreating expired data.

Compare counts, document/collection fingerprints, ordered compound-index definitions, options and domain relationships against the backup manifest. The extra temporary ownership collection is explicitly excluded from restored application metadata. Collection UUID changes are expected infrastructure differences, not remapping of research identifiers. After verified commit, drop only the two owned temporary databases and retain the backups. Stop on any mismatch; never repair persistent data to make verification pass.

## Executed results

Backup completed **2026-12-01 11:38:45.964 UTC**, pinned BSON snapshot timestamp `{t:1796125121,i:1}`. Resource-intensive operations ran sequentially on the existing replica set. No service interruption was needed or requested.

| Database             | Collections / BSON files | Records | Index definitions | Isolated restore result                                                |
| -------------------- | -----------------------: | ------: | ----------------: | ---------------------------------------------------------------------- |
| `phd_quest`          |                       13 |     143 |                30 | PASS: raw BSON fingerprints, types, IDs, options and indexes identical |
| `phd_quest_auth_dev` |                       21 |      33 |                54 | PASS: raw BSON fingerprints, types, IDs, options and indexes identical |

Restore verification completed **11:40:29.474 UTC**. Both temporary databases passed majority-commit readback; **zero** postcommit TTL removals occurred during restore verification. Relationship/progress summaries matched the backup, and raw equality covers the entire documents, including fields not summarized in the inspector. All 34 collection UUIDs were newly created as expected. Root document and embedded identifiers were not remapped. The two proof-owned temporary databases were removed; subsequent read-only listing confirmed **zero Mission 1 temporary databases remaining**.

## Retained artifacts

Private recovery root (Windows filesystem, outside Git/Docker contexts):

`D:\PhD\phd-quest\phd-quest-auth-stage-b\.artifacts\stage-f-m1-recovery-eb03a66dc3224c588e0548a9409b430f`

- `backups/phd_quest/*.bson` and `backups/phd_quest_auth_dev/*.bson`: **34 backup files, 101,358 bytes** total, including empty collections represented by metadata and empty BSON streams.
- `backup-manifest.private.ejson` and `backup-catalog.private.ejson`: complete counts, bytes, collection/record hashes, BSON IDs, original options/indexes and capture timestamp. `backup-analysis.private.ejson` is sensitive too.
- Initial/final/preservation manifests, private schema observations, immutable destination proposal, restore ownership/result proofs and exact snapshot/restore helper copies.
- `preservation-audit/`: 34 additional BSON evidence files, not additional recovery backups and not a second restore test.
- `SHA256SUMS.private.txt`: **84 retained files checksummed and reread successfully**. The checksum list's own SHA-256 is `2c7ec00fab3333e94971c2e8cc8c0c647d601f2ad522588ab1db163fda05cb29`; it does not recursively include itself.

Restricted root ACL was verified, and all **92 filesystem items** had no access rules outside the user's Windows account and SYSTEM. This is restricted local storage, not encryption or off-host redundancy. The native driver and recovery helper use existing installed dependencies; no package/install, persistent DDL or infrastructure change was made. The helper is ignored recovery tooling only, not the future migration implementation.

## Persistent data preservation

Per-record hashes and full persistent catalogs were compared across initial inventory, backup, final audit (11:43:25.845 UTC) and retained preservation snapshot (11:45:46.707 UTC).

| Interval                                 | Source `phd_quest`                                    | Destination `phd_quest_auth_dev`                                                                                                       |
| ---------------------------------------- | ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Inventory to backup                      | All 143 documents and catalog identical; revision 468 | 30 identical; three rate-limit record fingerprints changed; no additions/removals                                                      |
| Backup to final audit                    | All 143 identical; revision 468                       | 29 identical; three rate records and one session changed; no additions/removals                                                        |
| Backup to retained preservation snapshot | All 143 identical; revision 468                       | 26 identical; three existing rate records and one session changed; three expired rate records missing and three new rate windows added |

All catalog definitions remained identical. Target research remains empty, control revision **2** and initialization intent `empty`. Users, identities, password material, verification/status, workspaces, memberships, tokens and development marker are byte-identical. No manual verification/link/reset/login action was initiated by Mission 1, and no account changes were made by its tooling.

The running backend's observed field changes are narrowly verified against backup BSON: rate-limit `count`/`updatedAt`, and session `lastActivityAt`/`idleExpiresAt`/`expiresAt`/`updatedAt`. All newly added rate rows belong to windows beginning within the observation interval. These fields match the inspected `AuthGuard`, `AuthRepository.incrementRate` and session-touch code; token/CSRF/credential/version/revocation/fence fields did not change. The initial inventory retained hashes rather than full rate-row BSON, so that earliest interval has collection-level, not field-level, drift attribution. Actor and individual request attribution were not collected: normal concurrent runtime behavior is supported by evidence, not a claim that a particular user action was explicitly approved or observed.

The three missing rate rows had captured `expiresAt` values no later than the preservation snapshot and the original TTL index `expiresAt:1, expireAfterSeconds:0`: **provable TTL expiry**, distinct from the counter/session updates. Exact full-auth-database preservation is therefore **not claimed**. No unexplained protected-account/research mutation was found. This comparison concerns Mission 1 only; it does not rewrite Stage E's accepted Docker/Mailpit exception.

## Limits and reuse

The existing driver can restore these raw BSON streams through the retained recovery helper; they are not represented as an untested `mongorestore --oplogReplay` package. Catalog verification excludes source collection UUID equality when recreating namespaces. Existing authentication secrets/configuration are deliberately not in reports or copied by this backup; retain access to the ignored configuration separately. A local-volume loss could destroy both live data and these local backups: an approved secure off-host copy remains recommended and unexecuted.

Fresh backups and verification are mandatory during the later approved maintenance window. Do not roll the live auth database back to these snapshots merely to undo a workspace migration: that could resurrect expired sessions/tokens and revert legitimate subsequent account/security activity. See [rollback gates](05-rollback-and-recovery-plan.md).
