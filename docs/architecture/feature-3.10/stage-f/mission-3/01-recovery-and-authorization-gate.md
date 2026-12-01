# Recovery preparation and real-authorization gate

Mission 3 authorizes preparation and temporary writer suspension, not real migration yet. On 2026-12-01 the original immutable destination was rejoined successfully; both personal workspaces are empty, all three stored user records are preserved, no active timers or graph/index/collision conflicts were found. The user confirmed successful separate live Google signup and confirmed direct database writers will remain closed. This records user evidence; no provider flow was repeated.

The authenticated backend was stopped with authorization at approximately 14:00 UTC. Original backends/frontend were already stopped, application restart policies are `no`, MongoDB remains healthy and native frontend 4300 remains available as a process. No volume, account, database schema or index was changed. APIs stay stopped at this authorization gate; the frontend cannot write while its backend is suspended.

## Fresh recovery method, before capture

Reuse the approved Mission 1 helper after verifying all retained checksums. One pinned majority snapshot spans both persistent databases; capture original raw BSON, catalogs, ordered indexes, identifiers and capture timestamp. Compare catalogs before/after. Restore only into new proof-owned UUID temporary namespaces; require identical BSON/types/IDs/options/indexes and majority readback, then remove only those temporary databases. Normal TTL expiry is recorded separately. Original databases are never restore targets.

Backups stay in a new protected ignored directory. Encryption uses existing Node crypto AES-256-GCM with a random 256-bit key retained separately under the operator/SYSTEM ACL; no secret is put in chat, arguments or Git. The encrypted archive is staged under the user-authorized `D:\PhD\recovery`, which is **local staging, not off-host recovery**. Actual cloud upload/external-drive transfer and separate key/configuration accessibility require user confirmation before real authorization can be used.

## Verified recovery artifacts

Fresh snapshot completed **2026-12-01 14:04:07.041 UTC**: source 143 documents/13 collections/30 indexes, auth destination 26 documents/21 collections/54 indexes. Isolated restore completed 14:04:08.150 UTC: all **169 documents and 84 index definitions** matched, with original BSON/types/document IDs/options preserved and majority readback. Collection UUIDs were recreated as expected. Both owned temporary databases were removed; none remains. No postcommit expiry occurred during this restore check.

Restricted backup root: `D:\PhD\phd-quest\phd-quest-auth-stage-b\.artifacts\stage-f-m1-recovery-3ba07f501e054137b781ded386b84da1`. The helper's naming convention is retained for format compatibility; this is a fresh Mission 3 snapshot. All **41 artifact checksums** verify; checksum-list SHA-256 is `df6172375106c7fd62fb8065fcadd106137003fd7d9e48ec978c371bd4b063b8`. The original retained helper's 84 checksums were verified before reuse.

Encrypted staging archive: `D:\PhD\recovery\phd-quest-20261201-mission3-aebef43d\recovery.pqrec`, **228,900 bytes**, AES-256-GCM format `PHDQREC1`. Its SHA-256 is `1b0c4a0d77dc0d81a4457209a04ee53a3606a6686dba002397073bc0b32759a1`; a sidecar checksum file is adjacent. Actual authenticated decryption produced the original tar SHA-256 `511f8372df2857d5368e84efff3deaad7acdb258f086179836de40bb1ff6ebe8`.

Separate restricted key: `.artifacts/stage-f-m3-aebef43d3ccf448cb16c4806ee9147eb/recovery-key.private.ejson`. **Never upload it beside the archive or paste it into chat.** Retain it in a secure separate recovery location, together with separately accessible ignored `infra/.env.auth` configuration/keys. Neither the recovery key nor runtime/provider secrets are in the database archive. Use the existing envelope helper to decrypt into a protected directory, verify authenticated success/inner checksums, then restore into owned isolated databases before any separately authorized infrastructure recovery. No off-host transfer or retrieval confirmation is claimed yet.

## Final read-only preview and preservation

Preview captured **2026-12-01 16:53:12.575 UTC**: 142 research records to copy, source revision 468, destination revision 2, zero conflicts/warnings, original target empty. Both personal workspaces remain present and empty; all three stored user records and all credentials/identities/memberships remain unchanged. A membership-less stored user is preserved, not automatically adopted or recreated.

From writer suspension to preview, all source and protected auth records/catalogs match byte-for-byte. Six rate-limit rows disappeared with captured expiry dates under their existing TTL index; no unexplained additions/changes/deletions occurred. Auth totals therefore changed from 29 at suspension to 26 at backup and 23 at preview. This is provable TTL expiry, not account loss or exact full-auth-database equality. Source progress remains 145 XP, 34 receipts, 16 activity dates, 17 historical applied focus sessions and six unlocked achievements. No timer command, default seeding, reward recalculation or real progress write occurred.

Preview digest: `729a1658ca50ed94b533bdea6550b158a0d5928380438fea2779a63622d6ac68`. The signed preview expires for execution after 30 minutes; revalidate freshness before any authorized execution, and refresh/review changed evidence if necessary.

## Secure local review and user steps

Preparation evidence root: `.artifacts/stage-f-m3-aebef43d3ccf448cb16c4806ee9147eb/`. Open `REVIEW-DESTINATION.private.html` locally to inspect original immutable account/workspace/membership/provider-record IDs and the separately preserved workspace. The file contains no passwords/tokens and makes no network requests. Do not paste private IDs into chat/Git.

`authorization-request.private.ejson` remains **`approved:false`**. No signed real confirmation has been created. First transfer the encrypted archive and checksum off this computer; download/read back the copy and compare the ciphertext SHA-256. Confirm separate retrieval of the recovery key and required configuration/keys without sharing values. Then explicitly authorize the reviewed destination/preview. These confirmations are distinct: transfer completion alone is not migration permission.

## Stop condition

No real migration confirmation is generated and no real data is migrated in preparation. Present immutable IDs only through restricted local review files. Require separate user approval of the fresh preview/binding and verified recovery evidence. Off-host copy, required keys/configuration access and explicit real-execution authorization remain pending until confirmed. Real rollback requires its own separate authorization. Mission 4, deployment, merge and push remain unauthorized.
