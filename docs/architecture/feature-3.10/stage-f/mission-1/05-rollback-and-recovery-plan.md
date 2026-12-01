# Rollback and recovery plan

**Specification only; no rollback, migration or recovery of persistent data has been executed.** The original research database is read-only input and remains the first preserved reference, but is not a complete fallback after new authenticated work exists.

## Before destination commit

Abort the single destination transaction. Verify no receipt, no inserted research, unchanged predecessor control/initialization and no committed fence changes. Source fingerprints must equal the fresh cutover baseline. Handle unknown commit by receipt/status verification before calling it aborted. With the user's agreement, release the interrupted services according to their previous authorized state; never infer permission to start unrelated services.

## After commit, before acceptance or new research

Keep writers quiesced. Obtain explicit compensation approval and take a fresh destination snapshot first. A dedicated compensation command must require the exact run receipt, copied root-ID manifest, binding, expected postmigration revision and projected record fingerprints. Require no subsequent research/control change, no extra scope data, matching inserted rows and unchanged import provenance. Any failed precondition refuses deletion.

In one guarded destination transaction, delete **only** the imported IDs in their exact expected workspace/user scope, restore the prior initialization intent on the retained control row and advance the workspace revision monotonically again. Mark the receipt rolled back with audit evidence rather than erasing idempotency history. Retain the original control `_id` and workspace binding. Never lower account/membership fences, rewind revisions, remove users/identities/memberships, restore old session state or delete another workspace's records. The proposed receipt/compensation representation must be implemented and rehearsed only after Mission 2 approval.

Verify empty target research, restored predecessor intent, documented monotonic control/fence differences, unchanged protected account/other-user records and unchanged source. A whole-auth-database restore is not a valid shortcut for this scope-only operation. A compensated receipt must refuse automatic reexecution; another attempt needs a new approved plan and deliberate treatment of the retained receipt.

## After subsequent authenticated research or account activity

Refuse automatic compensation if the workspace revision/fingerprints changed, even if counts still match. Capture fresh complete source/destination backups, receipt and all later deltas first. Keep new task edits/completions, focus applications, rewards, achievements and meetings; do not overwrite them with the original journey. Require an explicit user decision between forward repair and a separately reviewed reconciliation/rollback plan that preserves or exports every new record and relationship. No automatic merge or ID remapping is permitted by this mission.

Legitimate later password, verification, Google linking, session/revocation, membership and other-user changes are independently protected. Workspace rollback must not revert them. The original application cannot simply be resumed as the sole source of truth after destination-only work; doing so would strand that work. Any source reopening/reconciliation requires a new explicit instruction and an auditable plan.

## Infrastructure disaster recovery

Database/volume failure is a different operation from compensating a workspace import or restoring an ordinary portable backup. Prerequisites: explicit disaster-recovery authorization, all affected writers quiesced, preserved latest available evidence/backups, verified artifact checksums, access-controlled recovery environment and availability of existing configuration/provider/encryption/rate keys. Access to a local backup on the failed disk is not off-host protection. Secure off-host copy/configuration availability must be confirmed before real cutover; not performed in Mission 1.

Restore raw full-database backups to newly owned isolated namespaces first, verify data/IDs/types/indexes/relationships and review subsequent account/security history. Replaying an old auth snapshot onto production may revive expired/revoked sessions or undo valid credentials/identities; it requires a separate reviewed reconciliation/security decision, never automatic rollback. Expired tokens/sessions must not be treated as usable just because raw backup bytes contain them. Restored collection UUIDs necessarily change, while document IDs remain preserved.

Only an explicitly approved infrastructure plan may replace persistent namespaces or alter indexes/configuration. Retain the original replica set and persistent volume; no removal/reset/destructive Docker recovery is implied. Mailpit/test-email restoration is outside this plan and its accepted Stage E exception remains closed.

## Recovery verification and stop conditions

Require complete manifests and file checksums, proof-owned restore destinations, raw BSON/count/index equality before release, correct ownership and graph integrity, monotonic version handling and fixed-clock reward/progress equivalence. Record any expiry or authorized later user activity separately from migration effects. If the chosen backup is incomplete, a private key/configuration prerequisite is missing, an unknown writer persists, receipt state is ambiguous, or later work cannot be preserved, stop and report the concrete blocker without deleting or repairing real data.
