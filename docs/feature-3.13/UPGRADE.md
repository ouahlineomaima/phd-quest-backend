# Feature 3.13 — production upgrade and rollback precautions

**Current policy - 7 December 2026:** Feature 3.13 is closed locally. Continue development on main. Production deployment, production PR creation, publication and merging remain intentionally deferred until explicit approval. This runbook does not authorize execution.

Prepared 6 December 2026. All ten reviews are accepted **locally**. This is an operator
runbook for a separately approved release, not an executed migration/deployment record.
Production remains authoritative at `https://phd-quest.pages.dev`, Render `phd-quest-api`,
Atlas `phd_quest_auth_production` with its existing database identity and keys.

## Changes that affect persisted data

| Area                    | Compatibility / operator action                                                                                                                                                                                                     |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Legacy roadmap          | Reads and legacy behavior remain supported. New management needs explicit workspace migration preview/confirm. No startup data conversion.                                                                                          |
| Flexible roadmap        | One workspace `roadmap_state` V2 document; additive phase/year/order and stable level context references. Existing level/checkpoint IDs, evidence, status and historical rewards are preserved.                                     |
| Startup metadata        | `ResearchPersistenceModule` creates missing allowed collections and registered indexes, including `roadmap_state_workspace_unique` and partial `roadmap_year_order_unique`. Validate privileges/index compatibility before release. |
| Focus/breaks            | Optional embedded current/latest break and explicit policy on newly started standalone breaks. No new Focus collection, index migration or destructive backfill; unmarked legacy breaks stay manual.                                |
| Achievements            | Read-only progress and current wording projections. No eligibility/catalogue/history migration or new reward.                                                                                                                       |
| Profile/workspace names | Existing name fields; authenticated guarded updates. Workspace minimum becomes one character (maximum 110); no record rewrite.                                                                                                      |
| Research backup         | Export is V2 when roadmap state exists, V1 otherwise; both may include optional break metadata. Updated reader accepts old files, validates references and restores related identities together.                                    |

No database rename, replacement, research transfer replay, account merge, reseed or global
migration is required. The local UX-demo upgrade helper is **not** a production launcher.

## Preflight and backups — required, not executed here

1. Coordinate an owner-approved quiet window. Close direct database writers and stale
   application tabs; finish active timers normally where practical. Do not edit timer
   records or disable authorization/origin/CSRF protections to make maintenance easier.
2. Verify the target's existing production ownership marker/database ID, account/workspace
   ownership, current roadmap versions, collection/index inventory and relevant grants
   through approved read-only inspection. Do not infer current production inventory from
   old migration counts. Preserve legitimate research and transient TTL differences.
3. Preserve a fresh **full account/database recovery snapshot**, indexes/identity metadata
   and separately secured hosting secrets/keys, plus each affected workspace's research
   export. Encrypt/authenticate the archive, verify checksum/decryption and perform an
   isolated owned-database restore/integrity comparison. Research JSON alone cannot recover
   credentials, Google identities or database identity.
4. Follow [production operations](../deployment/OPERATIONS.md) for the existing snapshot/
   recovery helpers and reviewed operator-runner requirement. There is no new standalone
   scheduled production backup tool. Do not use source-to-target transfer preview/execution
   as a routine backup after production accounts exist. Keep old artifacts/keys untouched;
   retain the accepted local-only recovery exception without claiming off-host protection.
5. Validate the new startup DDL's permissions and existing index compatibility. A conflict,
   unexpected topology, unrelated collection or missing ownership proof blocks release;
   do not delete data/indexes or relax boundaries to force startup.

The preflight and fresh recovery proof above remain operational release gates. No real
Atlas inspection or backup creation was performed by this consolidation.

## Deployment order and configuration

After separate publication/merge/deployment approval:

1. Review/publish both `main` histories through the existing `main` → `production` PR
   workflow. Keep existing projects/branches; no forced history rewrite.
2. Deploy the compatible **backend first**, using the existing Render build/start/health
   settings. It supports unconverted workspaces while registering the new contracts. Keep
   `APP_RUNTIME_MODE=auth-production`, Atlas URI/database ID, encryption/rate/proxy/provider
   secrets, HTTPS origin/allowed origins and restricted-beta policy unchanged.
   `AUTH_UX_DEMO` must be **unset**, never copied from local demo configuration.
3. Observe startup/index success and direct plus same-origin `/api/health`. A health pass
   is not data-conversion verification. Do not automatically retry ambiguous writes.
4. Deploy the matching frontend through the existing Pages production branch. Wrangler
   Production bindings, encrypted proxy secret, same-origin `/api`, cookies/redirects,
   preview isolation and no-store safeguards remain unchanged. No OAuth callback/origin
   change is required for this release's unchanged public URLs.
5. Have owners reload stale tabs before new management/break commands. Check normal sign-in,
   scoped research reads, dashboard/history, one representative guarded operation if approved,
   and session continuity without copied sessions or impersonation. No exhaustive provider
   regression is required; record actual production acceptance separately.

`render.yaml`, `wrangler.toml`, proxy and lockfiles retain their accepted hosting behavior.
Local 4200/3000 and all local research/recovery sources stay separate from production.

## Explicit roadmap upgrade — per workspace

The normal owner-facing upgrade flow uses these existing authenticated, CSRF-protected,
permission-checked endpoints; do not paste session tokens into logs or scripts:

1. Read `GET /api/roadmap/structure`. If `modelVersion: 2`, no conversion is required.
2. For a legacy workspace, request `POST /api/roadmap/migration/preview` and review inventory,
   revision, fingerprint and signed digest. Empty legacy structure or the recognized
   13-level Camp-plus-twelve topology can upgrade. Missing Camp, contradictory goal context,
   unexpected topology or dangling references require investigation, not inferred repair.
3. Under separate explicit owner confirmation, submit the preview's **current** `revision`,
   `fingerprint`, `digest` and `confirmation: "UPGRADE ROADMAP"` to
   `POST /api/roadmap/migration/confirm` exactly once. A changed source/revision fails safely;
   inspect and re-preview rather than bypassing it. Already-V2 migration is a no-op.
4. Verify the response's integrity result and a fresh export: original IDs/fields, goal,
   skill and meeting relationships, evidence/dates, progression, XP/streak/achievement and
   Focus history. New identity/topology fields are additive; display numbers are not IDs.
   Preserve unverified identity-less links as unverified. Keep conversion evidence private.
5. Record owner acceptance before resuming management/writers. Each workspace is independent;
   deploying the frontend does not authorize conversion of every account.

Checkpoint/level CRUD, future linking and completion retain required-checkpoint rules,
completed-history protection, signed destructive previews and manual progression. Roadmap
**replacement/import is not migration**: it intentionally resets roadmap validation/links
and must not be used as an upgrade shortcut.

## Rollback boundaries

**Do not blindly redeploy the Feature 3.12 backend.** Its startup collection allowlist lacks
`roadmap_state`; the new backend creates that collection even before any workspace converts.
The old binary can therefore refuse startup immediately after the additive DDL. New V2
topology and break metadata create further semantic/strict-reader incompatibilities.

After new data is written, an older backend may reject new backups, ignore a suspended break
when accepting Focus commands, use obsolete numeric roadmap behavior or reject short names
under old validation. Never strip metadata, drop the new collection/indexes, replay transfer,
or rewind accounts/history to make an old binary run.

- Prefer rolling forward a compatible fix, retaining the database and current writes.
- A code-only rollback is acceptable only to a proven compatible reader/API generation.
  The accepted pre-consolidation baselines are backend `5ca604a` and frontend `ce2ebd4`;
  they already support the new data/contracts. This consolidation adds no persisted format.
  Older frontend bundles must not send numeric mutations against converted V2 workspaces.
- A genuine pre-upgrade recovery requires separate approval, writer exclusion, a fresh
  snapshot of current state and a verified full recovery plan that accounts for subsequent
  legitimate activity. Workspace restore remaps identities and rotates edit versions by
  design; it is not physical point-in-time rollback or complete account recovery.
- Never reuse consumed authorization/old compensation proofs. Changed production activity
  invalidates historical baselines; uncertain commit status needs read-only reconciliation,
  not retry or forced rollback.

## Release readiness and limitations

Local acceptance is complete. Targeted synthetic checks/builds and repository scans are
recorded in [final acceptance](FINAL-ACCEPTANCE.md). No known application blocker is assumed
resolved merely by documentation: failed checks must be corrected before release.
Production preflight, fresh full recovery proof, explicit workspace conversion (if needed)
and post-deployment acceptance remain unexecuted operator gates.

Preserve the accepted local-only recovery and Docker/Mailpit exceptions; no off-host or exact
email preservation claim. Restricted beta, previously documented development-tool findings,
broader provider/privacy readiness and manual screen-reader testing remain as documented in
[Feature 3.12 status](../deployment/RELEASE-STATUS.md). No breaking dependency upgrade,
unrestricted registration or new feature is authorized here.
