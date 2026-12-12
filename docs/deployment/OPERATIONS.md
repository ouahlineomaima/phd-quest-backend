# Production operations

Feature 4 closure update: B4/B5 passed; no production release or configuration change is executed. The owner accepts a current application research export as temporary limited coverage for this release; full operational backup tooling remains deferred and its integrity is not verified. Do not replay migration or substitute a research export. Exact approved future deployment/configuration and rollback instructions: [release closure](../feature-4/RELEASE-CLOSURE.md).

Production at **https://phd-quest.pages.dev**, Render `phd-quest-api` and Atlas `phd_quest_auth_production` is authoritative. [Feature 3.12 acceptance](RELEASE-STATUS.md) records deployment, migration and manual checks. Local `phd_quest` and `phd_quest_auth_dev` remain protected recovery sources, with the existing MongoDB volume, keys, evidence and ignored development configuration retained.

## Deploy reviewed application changes

1. Develop in the existing canonical repositories on `main`. Keep `.env*`, `.artifacts`, credentials, research exports, receipts and keys ignored. Use the Node/lockfile versions and the affected checks; do not run production data tests.
2. Only after explicit approval for publication, fetch `origin/main` and `origin/production`, verify ancestry and review outgoing commits for secrets/private artifacts. Push `main` without rewriting history only if approved; create a separately approved `main` → `production` PR. Review/merge separately; do not reset production to main merely because production has merge commits.
3. Pages deploys the approved frontend `production` commit with its existing Git integration. Render uses the backend `production` branch, `npm ci --include=dev && npm run build`, then `npm run start:prod`; `render.yaml` disables automatic deploys, so deploy the approved revision manually. Keep production environment values and the database identity unchanged. Deployment never runs migration, restore or research initialization.
4. Check `/api/health` through Pages and the direct Render health endpoint, then perform a short real-user acceptance check. A sleeping Render service may take time to start. Do not automatically replay a timed-out mutation; inspect current state first. Never use copied user sessions for checks.

Existing ports, runtime bindings, OAuth callback, secret names and preview isolation are in [PRODUCTION.md](PRODUCTION.md). Keep the proxy secret encrypted in Cloudflare Production settings, matching Render; no production secrets in Preview or Angular assets.

## Backups

- **Workspace export:** Settings → Backup exports V2 research data for flexible-roadmap workspaces and V1 otherwise; use the updated reader for both. Retain it privately and encrypt it when appropriate. This export is not a full account/credential/database backup. Do not exercise restore as a routine health check.
- **Full account/research recovery:** retain the verified encrypted source and destination backups, their manifests and separate keys from the accepted migration. They are historical snapshots; ongoing production work requires fresh backups. No automatic/scheduled full-account backup job or standalone production-backup CLI is implemented.
- **Next full production backup:** use an approved operator window and a new restricted ignored directory with separate key storage. Use a temporary production-scoped read account, validate the existing production marker/database ID and pinned identity, then use the existing `atlas-transfer.identity`/`capture` snapshot helpers for the **production database alone**. The reusable `atlas-recovery.backup`, `openBackup` and local-only `restoreVerify` helpers encrypt, checksum, authenticate decryption and verify BSON/index restoration in a new owned local rehearsal database. A reviewed operator runner is required; do not use source-to-target migration preview/transfer as a routine backup command after identities already exist in production.
- Record snapshot time, durable record/index manifests, checksums, decryption/restore results and any legitimate concurrent activity. Preserve credentials and ownership; omit transient sessions/action tokens/rate limits from durable recovery exports. Keep hosting configuration/secrets in protected storage separately from data archives.

The existing **local-only recovery exception** remains accepted. No off-host verification is claimed. Keep keys separate from ciphertext and retain all existing recovery artifacts, including the original protected recovery folder. Do not rotate or remove keys during deployment. Atlas Free availability/backup limitations do not amount to a recovery SLA.

## Recovery and incidents

Pause production writers and close direct writers before any destructive recovery. Preserve a fresh snapshot of current production first. Verify encrypted backup authentication/checksums and restore into a newly owned isolated database before proposing a persistent restore. Compare exact BSON, credentials, Google identity subjects, ownership, relationships, indexes and historical progress; counts alone are insufficient. Do not copy old transient auth state or bypass database identity guards.

Persistent restoration, database identity rebinding, compensation and service cutover need a separately reviewed plan and explicit approval. After accepted migration, legitimate login/research activity changes fingerprints and may invalidate guarded compensation. Never force a rollback or restore an old local snapshot over later production work. A commit-time error requires read-only receipt/fingerprint reconciliation, not retry. Preserve failed journals/authorizations as well as successful receipts. [Guarded tool reference](RESEARCH-TRANSFER.md), [diagnostic history](ATLAS-TRANSFER-DIAGNOSIS.md).

After acceptance and the intended recovery window, revoke temporary migration/diagnostic access and operator IP rules while preserving the production application's credential/network rules. This closure does not change those grants or delete evidence.

## Future development

Local UI/API configuration remains 4200/3000; production secrets/Atlas URI must never be substituted into `infra/.env.auth` or local tests. Keep the old local research writer stopped by default. Use existing owned disposable test harnesses and synthetic data. Intentionally restarting the old local launcher would permit writes to a recovery/development copy, so first decide a separate development data policy; local work must never be merged back by replaying migration.

Keep `phd-quest_mongo_data`, `rs0`, the local databases, ignored provider configuration, Node tools and all recovery materials intact. No new repositories/worktrees, database resets, migrations, paid resources or future feature implementations are part of closure.

## Feature 3.13 release precautions

All reviews are locally accepted. Follow the [upgrade runbook](../feature-3.13/UPGRADE.md) for backend-first deployment, fresh full-account recovery proof, explicit per-workspace roadmap conversion and incompatible older-backend rollback restrictions. Startup creates additive collections/indexes but never converts research on boot. No release, live preflight or conversion is implied by this documentation.

## Current release policy - 7 December 2026

Feature 3.13 is closed locally, including the AI Agent Toolkit content refinement. Production deployment is intentionally deferred. Continue development on main with local commits; no push, production PR, merge or deployment until explicit approval for those actions. The deployment steps above are a future approved procedure, not standing publication authorization.

## Feature 4.2 operational gate

Phase D approves main publication and production PR review after local/manual acceptance. [Release instructions](../feature-4.2/RELEASE.md) are authoritative for the five deployment stages and deletion's recovery prerequisite. No PR merge/deployment/configuration or database operation is authorized; automatic deletion remains disabled.

See [security controls and recovery restrictions](../feature-4.2/REGISTRATION-SECURITY.md) and [Phase C local evidence](../feature-4.2/PHASE-C.md). New operational counters/receipts and additive indexes require a compatible backend; flags off do not permit downgrading to a backend that refuses the collection. Never clear usage/receipts or replay uncertain sends. Pending cleanup is initially disabled and needs dry-run review before deletion. Existing limited-recovery exceptions remain, not full operational backup evidence. Phase C authorizes only focused synthetic verification/acceptance, not production access, real-data cleanup or publication.
