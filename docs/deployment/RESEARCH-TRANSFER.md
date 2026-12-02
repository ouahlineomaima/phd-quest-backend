# Guarded authenticated research transfer to Atlas

Status: **completed and user accepted on 2026-12-02**. One newly authorized instrumented attempt committed 160 records and passed post-commit integrity verification; all eight production manual checks subsequently passed by user confirmation. [Closure](RELEASE-STATUS.md) records the outcome. Production is authoritative. Preserve both local databases and all failed/successful-run evidence. The procedures below are an operator reference, **not authorization to repeat migration**. Never reuse consumed approvals or replay the old local migration CLI against Atlas. Use [operations](OPERATIONS.md) for ongoing backup/recovery policy.

## Secure access configuration

1. In Atlas Network Access, temporarily allow only this computer's current public outbound IP (`/32`). Keep Render's existing rules; do not allow `0.0.0.0/0` for this operation.
2. Create a separate temporary Atlas database user with `read` on `phd_quest_auth_production` for inspection/preview/backup. After separate execution approval, grant that user `readWrite` on that database only, or replace its credentials with a dedicated temporary writer. Do not change the Render database credential or grant cluster administration. Remove the temporary user/IP rule after accepted cutover and the compensation window.
3. Create a **new**, ignored directory beneath backend `.artifacts/`, with separate `evidence` and `keys` children. Restrict each directory to the current Windows user and SYSTEM with inheritance disabled (Unix: mode 0700). The existing private-file helper refuses weaker permissions. Never reuse, rename or modify an old recovery directory.
4. Use a local editor, outside shell command history, to create `evidence/config.private.ejson` containing this JSON shape. Substitute credentials locally; never paste them into chat, Git, command arguments or logs:

```json
{
  "mode": "atlas",
  "sourceUri": "mongodb://127.0.0.1:27017/phd_quest_auth_dev?replicaSet=rs0&directConnection=true",
  "targetUri": "mongodb+srv://USER:ENCODED_PASSWORD@YOUR_CLUSTER.mongodb.net/phd_quest_auth_production?retryWrites=true&w=majority",
  "targetDatabaseId": "EXISTING_PRODUCTION_AUTH_DATABASE_ID"
}
```

Use the **existing** `AUTH_DATABASE_ID` from Render, not a newly generated identifier. Do not copy local `AUTH_ENCRYPTION_KEY`, rate keys, proxy secrets or provider configuration. The CLI never loads application environment files, boots Nest, initializes research or changes restricted-beta settings. Keep registration closed/allowlisted as currently configured; imported account verification/disabled states are preserved.

From a normal PowerShell session as your Windows user, in the canonical backend, this creates only new restricted directories (no credentials):

```powershell
$atlasRoot = Join-Path (Get-Location) ('.artifacts\atlas-transfer-' + [guid]::NewGuid().ToString('N'))
$e = Join-Path $atlasRoot 'evidence'
$k = Join-Path $atlasRoot 'keys'
foreach ($atlasPath in @($atlasRoot, $e, $k)) {
  $null = New-Item -ItemType Directory -Path $atlasPath
  $atlasAcl = New-Object System.Security.AccessControl.DirectorySecurity
  $atlasAcl.SetAccessRuleProtection($true, $false)
  foreach ($atlasSid in @([System.Security.Principal.WindowsIdentity]::GetCurrent().User,
    (New-Object System.Security.Principal.SecurityIdentifier('S-1-5-18')))) {
    $atlasRule = New-Object System.Security.AccessControl.FileSystemAccessRule(
      $atlasSid, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')
    $atlasAcl.AddAccessRule($atlasRule)
  }
  Set-Acl -LiteralPath $atlasPath -AclObject $atlasAcl
}
```

Open `$e/config.private.ejson` in your editor and enter the configuration privately. Verify `git check-ignore -- "$e/config.private.ejson"` reports it ignored before entering credentials. Keep the directory paths for later commands; do not commit generated files or weaken ACL checks if a command refuses access.

## Read-only preparation and recovery rehearsal

Run from the canonical backend using Node 24.22.3. `$e` and `$k` below denote the new restricted evidence/key directories; set them to local paths only. These commands do not write either real database. `backup` writes encrypted local artifacts and restores them only into newly reserved, random **local** rehearsal databases, which it verifies and removes with ownership checks. Get approval for handling real backup copies before running it.

```powershell
npm run migration:atlas -- inspect --config "$e/config.private.ejson" --out "$e/pins.private.ejson"
# Privately review pins against the intended Atlas host/database and Render database ID.
npm run migration:atlas -- prepare --config "$e/config.private.ejson" --pins "$e/pins.private.ejson" --out "$e/proof.private.ejson"
npm run migration:atlas -- preview --config "$e/config.private.ejson" --proof "$e/proof.private.ejson" --out "$e/preview.private.ejson"
npm run migration:atlas -- backup --config "$e/config.private.ejson" --proof "$e/proof.private.ejson" --preview "$e/preview.private.ejson" --keys "$k" --out "$e/recovery.private.ejson"
```

Identity checks use the exact SRV host/database boundary, `hello` replica-set/session capability, existing production marker/database ID, and pinned marker collection UUID/body on both ends. They do not use Atlas Free's unsupported `replSetGetConfig`. Missing/mismatched markers, unexpected collections, incompatible indexes, dangling relationships, active timers and all record/email/Google-subject/session-ID collisions fail closed. No account merging or ID reassignment is available. Indexes must already match the authenticated application's contract; the adapter performs no Atlas DDL.

Backups contain all durable records, raw BSON types, original controls/markers and collection/index definitions. Sessions, action tokens and rate limits are intentionally omitted. AES-256-GCM encryption, checksum/decryption verification and isolated raw-BSON/index restore verification reuse the accepted recovery helpers. Key files remain separate from ciphertext files. The existing **local-only recovery exception** remains explicit; this is not off-host verification. Store keys separately according to that accepted policy and do not touch the existing recovery folder.

## Separately approved cutover

Stop application writers on **both** ends and close Compass/direct writers; end active timers normally. External writer exclusion is an operator responsibility, not a database-wide lock supplied by this offline tool. Re-run preview and backup with new output paths/proof if any durable data changes. Caps: 10,000 transferred records, 8 MiB raw transfer; 32 MiB per encoded backup. Exceeding a cap requires review, not automatic batching.

After reviewing the private preview, create `decision.private.ejson` locally:

```json
{
  "approved": true,
  "operation": "transfer",
  "previewDigest": "EXACT_REVIEWED_PREVIEW_DIGEST",
  "approvedAt": "CURRENT_UTC_ISO_TIMESTAMP",
  "writersStopped": true,
  "directWritersClosed": true,
  "localRecoveryExceptionAccepted": true
}
```

```powershell
npm run migration:atlas -- approve --config "$e/config.private.ejson" --proof "$e/proof.private.ejson" --preview "$e/preview.private.ejson" --decision "$e/decision.private.ejson" --out "$e/approval.private.ejson"
# ONLY after separate explicit real-transfer approval:
npm run migration:atlas -- transfer --config "$e/config.private.ejson" --proof "$e/proof.private.ejson" --preview "$e/preview.private.ejson" --approval "$e/approval.private.ejson" --recovery "$e/recovery.private.ejson" --journal "$e/attempt.private.ejson" --out "$e/receipt.private.ejson"
npm run migration:atlas -- verify --config "$e/config.private.ejson" --proof "$e/proof.private.ejson" --preview "$e/preview.private.ejson" --receipt "$e/receipt.private.ejson" --out "$e/verification.private.ejson"
```

Preview, approval and recovery evidence expire after 30 minutes. Revalidation binds source/target fingerprints, catalogs, pinned identities and verified recovery files. Authorization is consumed by a no-overwrite attempt journal before writes. Inserts and exact BSON verification occur in one destination snapshot/majority transaction; source records are never written. There is no cross-cluster transaction or automatic replay/retry. Keep writers stopped through verification and manual acceptance. Collection UUIDs remain target-local; all account/research IDs remain unchanged.

Preserved: Argon2 hashes and credential versions, Google issuer/subject identities, account verification states/timezones, ownership/membership fences, task and checkpoint identities, manual states, XP ledger, daily activity, achievements, skill/meeting history and focus durations. No recalculation/reward/seed occurs. Per-workspace revision and initialization state are preserved; old `migrationReceipt` controls remain in the source backup, not the production control record. Source development/test markers are not imported, and production identity/keys remain unchanged. No persistent migration receipt collection is introduced.

Require fresh user login and a short dashboard/history/second-workspace check. Password hashes are independent of `AUTH_ENCRYPTION_KEY`; encrypted PKCE state belongs to omitted transient tokens. Existing Google client settings must continue to identify the intended production callback; do not retest live providers automatically.

## Failure and guarded compensation

Before commit, errors abort the destination transaction. If connection loss makes commit status uncertain, **do not rerun transfer**. Preserve the attempt journal and its `.receipt` file, written before commit. Use that prepared receipt with `verify` to determine exact post-state; a false result requires private read-only reconciliation, not an assumption that nothing committed. If writing the final output fails, the journal receipt remains the recovery reference.

Compensation needs a **new, explicit decision** with `operation: "compensate"`, the original preview digest and fresh writer/recovery confirmations. Sign it with `approve-compensation` using the original proof/preview plus `--receipt`; execute `compensate` with the same config/proof/preview/receipt and new `--approval`, always choosing a new `--out` file. It removes only the exact imported IDs in a transaction, and requires pinned identity, exact complete durable post-state, no imported-user sessions/tokens and exact restoration of the original target fingerprint. It does not restore over existing records or drop a persistent database.

Any later research/account mutation, workspace revision change, catalog change or imported-user authentication activity can make compensation ineligible. TTL expiry of unrelated transient records is excluded from durable fingerprints. When guarded compensation refuses, preserve both databases and backups for reconciliation; never force rollback or overwrite subsequent legitimate work. No automatic persistent restore is provided.

## Targeted verification

`npm run test:migration:atlas` requires explicit `ATLAS_SYNTHETIC_URI=mongodb://127.0.0.1:27017/admin?replicaSet=rs0&directConnection=true`, plus new restricted `ATLAS_TEST_EVIDENCE` and `ATLAS_TEST_KEYS` directories. It creates only random `phd_quest_atlas_test_<nonce>_{source,target}` databases and owned local restore databases. Synthetic mode cannot be selected through the operator CLI. The dedicated `atlas.cjs` entry stays outside the old migration suite's `*.test.cjs` glob so its environment and recovery requirements remain independent. Never point tests at persistent databases or supply live provider credentials.

The original preparation, real Atlas inspection, collision checks, backup/restore evidence, writer exclusion, newly approved transfer and production manual acceptance are complete. Any future transfer requires a fresh reviewed scope, evidence and explicit authorization; existing production identities must not be overwritten or automatically merged. See [verification](VERIFICATION.md) for reused evidence and remaining deferred checks.
