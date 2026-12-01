# Recovery, authorization and execution evidence

## Recovery retained unchanged

Fresh pinned snapshot: **2026-12-01 14:04:07.041 UTC**, source 143 documents/13 collections/30 indexes; destination 26 documents/21 collections/54 indexes. Isolated restoration completed at 14:04:08.150 UTC: **169 documents and 84 index definitions** matched original BSON/types/IDs/options with majority readback. Both proof-owned temporary databases were removed. All **41 backup artifact checksums** verified. Persistent databases were never restore targets.

Protected fresh backup root: `D:\PhD\phd-quest\phd-quest-auth-stage-b\.artifacts\stage-f-m1-recovery-3ba07f501e054137b781ded386b84da1`. Its checksum manifest SHA-256 is `df6172375106c7fd62fb8065fcadd106137003fd7d9e48ec978c371bd4b063b8`.

User-retained local encrypted archive: `D:\PhD\recovery\phd-quest-20261201-mission3-aebef43d\recovery.pqrec`, **228,900 bytes**, AES-256-GCM `PHDQREC1`. SHA-256: `1b0c4a0d77dc0d81a4457209a04ee53a3606a6686dba002397073bc0b32759a1`. Authenticated decryption matched tar SHA-256 `511f8372df2857d5368e84efff3deaad7acdb258f086179836de40bb1ff6ebe8`. Keep the separate restricted recovery key and ignored `infra/.env.auth` configuration/keys accessible; neither is contained in the database archive.

The user completed the three preparation steps, explicitly authorized real migration, then instructed: “you can go ahead just don't touch the folder it's enough for me to store it locally only”. This supersedes the off-host prerequisite with explicit local-only risk acceptance. **No off-host copy/read-back is claimed or verified.** The folder and its archive/sidecar were read/hashed only during execution; pre/postmigration and postrestart comparisons confirm identical names, sizes and bytes. No new recovery-folder files or permission changes were made.

## Authorization and transaction

The historical `authorization-request.private.ejson` remains unapproved as preparation evidence. A separate approved private decision records the explicit real-migration instruction and subsequent local-only waiver. It binds a newly refreshed signed preview with source/destination fingerprints identical to the previously reviewed data and the original immutable destination. No email/order inference was used.

Both API ports (3000/3100, IPv4/IPv6) were closed and legacy restart policies disabled before execution. The user confirmed direct database writers/Compass remain closed; no active timer required resolution. File hashes, verified restore evidence and binding were revalidated immediately before the single transaction and commit.

Execution evidence captured **2026-12-01 17:28:31.584 UTC** reports **committed**: 142 research records copied, source 143 records unchanged, destination 23 -> 165 records. Destination control revision advanced **2 -> 3**, retained its ID, recorded `journeyInitialization.source: restore`, and committed signed durable provenance atomically. Source revision remains **468**. No blind retry or rollback occurred.

Protected evidence root: `.artifacts/stage-f-m3-aebef43d3ccf448cb16c4806ee9147eb/`. Execution prefix: `real-8d1258d2-a565-4cd6-9a03-7f5839d48c58-`. Separate preview, authorization, confirmation, execution, integrity, folder-state and postrestart evidence are retained. Original preparation manifests remain historical; subsequent evidence is sealed separately.

The append-only manual-acceptance manifest seals 36 private evidence files; manifest SHA-256: `cd785d82ed15f351f48c95f66440fbb07b7d9dc8cf88fd9f2f51ba0d564ac724`.

## Preservation results at migration verification

Copied records: weekly plans 2; goals 20; roadmap levels 13; research skills 24; skill categories 6; skill-tree state 1; supervisors 1; meetings 0; focus sessions 17; XP transactions 34; daily activity 16; achievements 8.

All research IDs, embedded IDs, timestamps, relationship identities, optional descriptions, manual progress states and raw BSON match the approved ownership-only transformation. Workspace-only ownership applies to eight collections, user/workspace ownership to four activity collections. History remains **145 XP**, 34 XP receipts, 16 activity dates, 17 applied focus sessions and six unlocked achievements. No seeding, reward recalculation, remapping or additional research activity occurred.

Strict verification before runtime restart confirms accounts, credentials, identities, memberships, both workspaces and all unrelated records byte-for-byte unchanged. All three stored users were retained, including the preexisting membership-less record; both actual accounts and their two personal workspaces remain intact. The other workspace contains no imported research.

Six preexisting rate-limit records expired under their original TTL between suspension and execution; destination totals were 29 at suspension, 26 at backup, 23 before migration. This is evidenced expiry, not account loss. After restart, normal browser activity touched two existing sessions' activity/expiry/update timestamps and created three rate-limit counters. Session IDs/security fields and all account/identity/membership/workspace records remain unchanged. Whole-auth-database equality is therefore **not** claimed after restart.

Accepted Stage E Docker/Mailpit exceptions remain accepted; exact preservation of affected test emails is not claimed and no further investigation was performed.

## Stored users and personal workspaces

The existing committed-execution summary (2026-12-01 17:28:31.584 UTC), postrestart summary (17:34:35.793 UTC) and protected immutable-binding evidence establish **three stored users and two personal workspaces**. These are preserved inventory counts, not three claimed user-tested accounts. No fresh database inspection was necessary for documentation closure.

| Existing record                    | Workspace association                     | Evidence and disposition                                                                                                                                  |
| ---------------------------------- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Original permanent user            | Original personal workspace; active owner | Immutable user/workspace/membership/provider binding verified. Only this workspace received the 142 research records. User accepted the migrated journey. |
| Second Google-account user         | Separate personal workspace               | Preserved independently; user validated login, isolation, logout and return to the permanent account. No original-account research is visible.            |
| Additional preexisting stored user | No membership in the captured inventory   | Retained unchanged. No workspace adoption, account recreation, deletion or inferred identity reconciliation. Its purpose is not assumed.                  |

Private identifiers and emails remain in protected local evidence, not this documentation. All three user records, credentials, identities, memberships and both workspaces were preserved by the migration. Closure performs no account, research, database, infrastructure or recovery-folder changes.

The user's subsequent 15-check approval closes the historical manual-acceptance gate. Existing private summaries and sealed manifests intentionally retain their original capture-time status, including `pending-user`; they are not rewritten to imply that later user acceptance was observed during the earlier automated run.
