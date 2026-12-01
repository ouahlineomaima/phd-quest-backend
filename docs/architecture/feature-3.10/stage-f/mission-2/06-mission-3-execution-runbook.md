# Mission 3 execution runbook - not authorized to execute

**Mission 2 does not enable real migration.** The current CLI supports read-only persistent inspection/preview and the complete owned-rehearsal workflow. Real confirmation, migration and rollback deliberately return `PERSISTENT_EXECUTION_DISABLED`. There is no environment variable/flag to bypass this. Before Mission 3, obtain explicit user approval and review a narrow execution-only gate for the exact persistent namespaces and approved immutable binding. Keep restore/drop/cleanup permanently restricted to owned rehearsal databases; never enable real execution by weakening their shared guards.

## Mission 2 reproduction

From `phd-quest-auth-stage-b`, use an existing supported Node 24 executable. The following values are paths/connection metadata, not credentials:

```powershell
$nodeCommand = 'D:/PhD/phd-quest/phd-quest-backend/.artifacts/tools/node24/node-v24.22.3-win-x64/node.exe'
$env:MIGRATION_MONGODB_URI = 'mongodb://127.0.0.1:27017/admin?replicaSet=rs0&directConnection=true'
$env:MIGRATION_BACKUP_DIR = 'D:/PhD/phd-quest/phd-quest-auth-stage-b/.artifacts/stage-f-m1-recovery-eb03a66dc3224c588e0548a9409b430f'
$env:MIGRATION_EVIDENCE_DIR = 'D:/PhD/phd-quest/phd-quest-auth-stage-b/.artifacts/stage-f-m2-rehearsal-ec7beda6497443189ed615b9c2eef8e8'
& $nodeCommand node_modules/typescript/bin/tsc -p tsconfig.auth.json
& $nodeCommand --test --test-concurrency=1 test/research-migration/functional.test.cjs test/research-migration/identity.test.cjs test/research-migration/integration.test.cjs test/research-migration/mapping.test.cjs
& $nodeCommand --test test/research-migration/angular.browser.cjs
```

Build `phd-quest-frontend-auth-stage-e` with its existing `ng build` before the browser command. Tests use new UUID pair/proof names and clean only their own resources. Already-expired copied auth rows settle through native TTL before signing fixture baselines. No live credentials or provider configuration are loaded. Do not run these commands with API override variables or redirect their database names to persistent databases.

## Restricted evidence and exact rehearsal CLI sequence

Create a **new** private directory beneath the backend's `.artifacts` for each operator run. Example Windows ACL preparation (current operator and SYSTEM only):

```powershell
$runDirectory = Join-Path (Resolve-Path '.artifacts').Path ('stage-f-run-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $runDirectory -ErrorAction Stop | Out-Null
$runAcl = New-Object System.Security.AccessControl.DirectorySecurity
$runAcl.SetAccessRuleProtection($true, $false)
$runUser = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
$runAcl.SetOwner($runUser)
$runAcl.AddAccessRule((New-Object System.Security.AccessControl.FileSystemAccessRule($runUser, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')))
$runAcl.AddAccessRule((New-Object System.Security.AccessControl.FileSystemAccessRule('SYSTEM', 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')))
Set-Acl -LiteralPath $runDirectory -AclObject $runAcl
$cliCommand = 'scripts/research-migration/cli.cjs'
& $nodeCommand $cliCommand create --out "$runDirectory/proof.private.ejson"
& $nodeCommand $cliCommand restore --proof "$runDirectory/proof.private.ejson" --backups $env:MIGRATION_BACKUP_DIR --out "$runDirectory/restore.private.ejson"
```

Prepare `binding.private.ejson` locally with the explicitly reviewed `userId`, `workspaceId`, `membershipId`, `googleIdentityId` and `passwordIdentityId` string IDs from that restored destination. Do not select by email/order and do not paste IDs into Git/chat. Review preview conflicts/timers and let expired clone security rows settle before proceeding. Set `$approvedDigest` to the locally reviewed preview digest; it is not permission for real execution.

```powershell
& $nodeCommand $cliCommand preview --proof "$runDirectory/proof.private.ejson" --binding "$runDirectory/binding.private.ejson" --out "$runDirectory/preview.private.ejson"
& $nodeCommand $cliCommand confirm --proof "$runDirectory/proof.private.ejson" --preview "$runDirectory/preview.private.ejson" --binding "$runDirectory/binding.private.ejson" --digest $approvedDigest --out "$runDirectory/confirmation.private.ejson"
& $nodeCommand $cliCommand execute --proof "$runDirectory/proof.private.ejson" --preview "$runDirectory/preview.private.ejson" --confirmation "$runDirectory/confirmation.private.ejson" --out "$runDirectory/execution.private.ejson"
& $nodeCommand $cliCommand verify --proof "$runDirectory/proof.private.ejson" --preview "$runDirectory/preview.private.ejson" --out "$runDirectory/verification.private.ejson"
& $nodeCommand $cliCommand status --proof "$runDirectory/proof.private.ejson" --preview "$runDirectory/preview.private.ejson" --out "$runDirectory/status.private.ejson"
```

An explicitly approved rehearsal compensation and cleanup use:

```powershell
& $nodeCommand $cliCommand rollback --proof "$runDirectory/proof.private.ejson" --preview "$runDirectory/preview.private.ejson" --confirmation "$runDirectory/confirmation.private.ejson" --out "$runDirectory/rollback.private.ejson"
& $nodeCommand $cliCommand status --proof "$runDirectory/proof.private.ejson" --preview "$runDirectory/preview.private.ejson" --out "$runDirectory/rollback-status.private.ejson"
& $nodeCommand $cliCommand cleanup --proof "$runDirectory/proof.private.ejson" --out "$runDirectory/cleanup.private.ejson"
```

Output filenames refuse overwrite. For an ambiguous operation, choose a fresh status output filename and inspect the durable receipt; do not blindly repeat execute/rollback. Keep all manifests/keys/results after cleanup. Never substitute a whole-auth-database restore.

## Real-data inspection and explicit approval

These commands are read-only against the two persistent databases and leave ownership unchanged:

```powershell
& $nodeCommand $cliCommand prepare-inspection --out "$runDirectory/persistent-readonly-proof.private.ejson"
& $nodeCommand $cliCommand inspect --source phd_quest --destination phd_quest_auth_dev --out "$runDirectory/persistent-inspection.private.ejson"
& $nodeCommand $cliCommand preview --proof "$runDirectory/persistent-readonly-proof.private.ejson" --binding "$runDirectory/reviewed-permanent-binding.private.ejson" --out "$runDirectory/persistent-readonly-preview.private.ejson"
```

The permanent binding must be freshly reviewed using immutable account/workspace/member/provider IDs, not copied blindly from Mission 1. Reject nonempty target research, inconsistent ownership, changed verified/active OWNER state, source/schema/index drift, ID collisions or active/paused/unfinished relevant timers. This read-only proof cannot be confirmed/executed by the current CLI. Mission 3 must separately authorize the exact selected destination, fresh backup/plan digest and execution-only gate. No generic live-mode switch is provided here.

## Maintenance and fresh recovery prerequisites

Before any real write, obtain a bounded interruption approval covering original research backend and **all users** of the authenticated backend. Inspect actual states/ports and ownership first:

```powershell
docker ps -a --filter 'name=phd-quest-' --format '{{.Names}}|{{.State}}|{{.Status}}|{{.Ports}}'
docker inspect --format '{{.Name}}|{{.HostConfig.RestartPolicy.Name}}' phd-quest-backend-1 phd-quest-auth-auth-backend-1
Get-NetTCPConnection -LocalPort 3000,3100 -State Listen -ErrorAction SilentlyContinue
```

Have the user explicitly resolve active timers through existing versioned UI commands before the window. Do not stop/pause/discard/apply timers for them. With distinct maintenance approval, stop/drain the identified source and destination API processes; for the currently known containers the exact stop command would be `docker stop phd-quest-backend-1 phd-quest-auth-auth-backend-1`. A stopped container does not account for a native process on those ports: identify it rather than killing unrelated processes. Leave MongoDB/rs0, the volume and Mailpit untouched.

Prevent daemon restarts, automatic container/process restarts, Compass writes and other administrative scripts throughout the window. If that exclusive interval cannot be assured, refuse cutover and seek separately approved stronger access controls or restart-policy restrictions. Do not automatically change policies or start the legacy app. A fresh independent read immediately before commit is an additional check, not a substitute for exclusivity.

Take **fresh** complete backups of both persistent databases after writers drain. The retained Mission 1 snapshot helper implements the approved online pinned-snapshot method; verify its existing checksums before use, create a new restricted recovery directory following its `stage-f-m1-recovery-<32hex>` naming contract, then run from the backend worktree:

```powershell
$snapshotHelper = Join-Path $env:MIGRATION_BACKUP_DIR 'snapshot-restore-helper.private.cjs'
& $nodeCommand -e "require('./scripts/research-migration/recovery.cjs').verifyBackupFiles(process.argv[1]); console.log('Retained helper checksums verified')" $env:MIGRATION_BACKUP_DIR
$freshRecoveryDirectory = Join-Path (Resolve-Path '.artifacts').Path ('stage-f-m1-recovery-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $freshRecoveryDirectory -ErrorAction Stop | Out-Null
# Reuse the restricted current-operator/SYSTEM ACL prepared above.
Set-Acl -LiteralPath $freshRecoveryDirectory -AclObject $runAcl
& $nodeCommand $snapshotHelper backup $freshRecoveryDirectory
& $nodeCommand $snapshotHelper restore $freshRecoveryDirectory
```

The helper's folder convention is a format constraint, not permission to reuse old baselines. Review its new manifests/results; both restored proof-owned temporary databases must verify and clean up. Generate a new checksum list after verification, including all retained files except the checksum list itself:

```powershell
$checksumLines = @(Get-ChildItem -LiteralPath $freshRecoveryDirectory -Recurse -File | Where-Object Name -ne 'SHA256SUMS.private.txt' | Sort-Object FullName | ForEach-Object {
  $relativeArtifact = $_.FullName.Substring($freshRecoveryDirectory.Length + 1).Replace('\','/')
  (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant() + '  ' + $relativeArtifact
})
[IO.File]::WriteAllText((Join-Path $freshRecoveryDirectory 'SHA256SUMS.private.txt'), ($checksumLines -join "`n") + "`n", (New-Object Text.UTF8Encoding($false)))
& $nodeCommand -e "require('./scripts/research-migration/recovery.cjs').verifyBackupFiles(process.argv[1]); console.log('Fresh recovery checksums verified')" $freshRecoveryDirectory
```

Verify every new checksum and obtain secure off-host recovery protection with restricted/encrypted storage under a separately approved destination. Confirm access to the current ignored runtime configuration and required encryption/rate/provider keys without printing them. These preparations and the off-host copy are **not executed by Mission 2**. Local artifacts on the live disk alone are not sufficient disaster protection.

## Cutover, acceptance and recovery gates

After the separately reviewed execution-only gate is approved, use a fresh explicitly confirmed permanent plan and the same `execute`, `verify`, `status` and guarded `rollback` command shapes above. The current code deliberately refuses them for persistent names. Never change a proof to pretend persistent data is a rehearsal, add source ownership markers, relax cleanup/drop rules or use portable restore to migrate.

Require one majority transaction, all transformed raw BSON/IDs and graphs/progress/rewards equal to the new baseline, exact control/receipt state, unchanged source/catalog/accounts/other workspaces and no active timer. Retain both pre/post evidence sets. Keep APIs quiesced until database verification passes. Resume only the approved authenticated backend/runtime for owner desktop/mobile and access-denial acceptance; the known container restart command would be `docker start phd-quest-auth-auth-backend-1`. Original backend/frontend reopening is a separate user decision. Do not rebuild/recreate infrastructure or auto-start legacy services.

Record deliberate postmigration UI writes separately from migration effects. Once any new research/revision occurs, ordinary compensation must refuse; preserve fresh backups and all new data and obtain an explicit reconciliation decision. Before acceptance with unchanged imported scope, a separately authorized compensation can remove only proven imported effects, restore predecessor initialization and advance revision monotonically, preserving all account/security changes and other scopes. Unknown commit status requires durable receipt inspection. Infrastructure disaster recovery requires another explicit plan, not a full-auth restore as routine migration rollback.

Complete the [measurable acceptance specification](../mission-1/06-acceptance-criteria.md), report any unexecuted check honestly and obtain final user acceptance. No deployment, merge, push or further stage starts automatically.
