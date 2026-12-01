# Maintenance, consistency and failure strategy

**Design only. No service or research-write interruption is authorized by Mission 1.** The online recovery snapshot did not need a pause. A real cutover does: the user may continue original-app daily work, and the running authenticated backend performs normal security maintenance even on read requests.

## Mission 3 execution gates

1. Obtain new explicit authorization for real migration, the immutable destination binding, proposed write allowlist and bounded interruption. State that stopping auth backend 3100 affects **all** users' research and authentication flows. Inspect actual original 3000, isolated 3100, frontend and MongoDB states first; never assume services are stopped.
2. Require no active/paused/unfinished source session and no active destination session for the owner across workspaces. If present, let the user explicitly finish, apply, discard or otherwise resolve it through existing versioned timer commands **before** maintenance. Do not automatically stop/pause/discard, manufacture elapsed time or apply a historical session. Record fresh timer fingerprints.
3. With approval, quiesce original backend 3000 and authenticated backend 3100; drain in-flight requests and long-running transactions, then confirm both are stopped and cannot automatically restart during the window. No MongoDB stop, volume action, global TTL disable, container rebuild or Mailpit recovery. Existing frontends may show unavailable APIs; no new maintenance UI is implied.
4. Establish an explicit no-Compass/no-script/no-other-writer interval for all administrators and processes able to reach this shared replica set. The offline operator is the only research writer. If this cannot be assured, refuse cutover; a stronger database credential/network restriction would need separate approval. Stopping app services alone is not protection against a privileged database client.
5. Take **fresh complete snapshots of both databases**, verify checksums and isolated restore, and capture fresh scope/reward/progress/index/account baselines after draining. Mission 1 backups are recovery evidence, not a valid frozen baseline for work done afterward. Preserve access to ignored configuration and agree on off-host recovery protection before proceeding.
6. Regenerate the immutable destination proposal and migration plan. Require fresh user confirmation of locally reviewed user/workspace/membership IDs plus plan/backup digest. Refuse unexpected research, changed verification/provider/OWNER state, altered initialization, root/natural/global-session collisions, schema/index drift or active timers. This confirmation does not allow merging into a nonempty workspace.

Do not perform timer commands during a migration write transaction. Historical receipts and exact server-authoritative durations are data, not events to replay. Leases and owner tokens are not transferable active ownership; the no-active-session gate avoids that problem entirely.

## Atomic boundary and concurrency

Read source through a pinned majority snapshot and require its full record/catalog fingerprints plus legacy revision to match the fresh approved baseline immediately before the transaction and again before commit. Source is read-only throughout. No control-revision bump or migration marker is written to the original database.

All destination inserts and control changes use one transaction on the existing connection/replica set, snapshot read concern and majority write concern. It rechecks the bound user/identities/workspace/membership, empty research, scoped control revision and receipt absence, collision constraints and relevant global timer constraints. Use same-document compare-and-set fence/control writes as [specified in mapping](03-migration-mapping-and-design.md#control-and-initialization-transformation). Native unique indexes enforce real uniqueness; no portable restore, default seeding or reward service call runs.

Stopping/draining services plus exclusive operator access is the source/destination cross-database write barrier; revision checks alone cannot detect every privileged raw write. Source fingerprints catch raw writes missed by legacy revision, but neither checks nor a MongoDB transaction revoke administrator privileges. The explicit administrative moratorium is a prerequisite, not an unimplemented claim of a durable global lock. If unknown writers remain, stop before execution and request a reviewed stronger restriction.

Use one deterministic run ID and immutable plan. Transient transaction retry may retry database operations only. On uncertain commit, inspect the receipt with majority consistency: matching receipt plus complete dataset means already applied; absent receipt plus unchanged empty baseline means safe to retry under the same approved plan; contradictory or partial evidence requires refusal and retained diagnostics. Never drop data or clear a receipt to make rerun succeed.

## Postcommit boundary

Keep both APIs quiesced while comparing all copied fields after removing only the added ownership fields; verify control/fence allowlist, counts, complete relationships, rewards, fixed-clock progress, all protected accounts and source fingerprints. Any mismatch blocks service release and invokes the reviewed recovery decision. Atomically committed data is not yet user acceptance.

With explicit approval, resume authenticated backend for limited final UI/security acceptance. Do not resume the legacy backend merely to check source data: its startup can perform legacy initialization writes. Original-app reopening remains a separate user decision. No writer from the original app may overlap migration verification. Final authenticated acceptance actions that intentionally create/reopen/complete tasks are new user work and must be separately recorded, not hidden as migration effects.

Once authenticated research resumes, any workspace revision or dataset change disables simple compensation. Retain the receipt, fresh final evidence and backups. Scope-only rollback must never reset another workspace or auth database. Source can be reread to prove preservation but no persistent database is rewritten for a test.
