# Feature 4 / Feature 4.1 — final local release closure

11 December 2026. **Closed locally; production release not executed.** The owner approves B4 verification, all 9 B5 manual checks and the Privacy/Terms wording. The release remains blocked on a fresh verified operational production backup. Local commits are authorized; publication, PRs, merges, deployment and hosting configuration changes are not.

## Acceptance and review

| Evidence                                                      | Status                                                          |
| ------------------------------------------------------------- | --------------------------------------------------------------- |
| B4 affected frontend results                                  | PASS, 57                                                        |
| B4 affected backend results                                   | PASS, 26, including parent tests                                |
| Backend and frontend builds                                   | PASS, once each during B4                                       |
| Isolated integrated browser scenario                          | PASS                                                            |
| B5 manual acceptance                                          | PASS, 9/9 — user validated                                      |
| Public Privacy and Terms wording                              | APPROVED — owner                                                |
| Resend sending domain and outgoing delivery                   | PASS — owner reported                                           |
| Cloudflare Email Routing and incoming support delivery        | PASS — owner reported                                           |
| Fresh encrypted production backup / integrity / separate keys | BLOCKED — no suitable reviewed production-only runner available |
| Current production database/access inspection                 | NOT EXECUTED                                                    |
| Publication, deployment and open-mode activation              | NOT EXECUTED                                                    |

Reuse [B4](../feature-4.1/PHASE-B4.md), the accepted Phase A 25/25 local and 13/13 production checks, and previous Feature 4 evidence. No regression campaign, build, browser scenario or provider test was repeated during closure. No URL correction or application behavior change was needed.

Final review covers integrated auth policies, recovery/coordination, conditional durable victory claims, public policies and Help, tests and synthetic tooling. New private fixture passwords/keys are generated into ignored restricted files; tracked test values are synthetic examples, not operator credentials. No private config, backup, recovery key, research export, generated build or dependency artifact is included. High-signal scans and final staged-path/content review supplement the source diff review; this is not a guarantee of absence of every possible secret.

Help & Guide remains consistent: conditional open registration, mandatory verification, public legal/contact links, silent social refresh, cooldown recovery and continued authoritative timers. No new workflow was introduced during closure, so no in-app content change was necessary.

## Accepted risks and next priority

The owner explicitly accepts the documented distributed-registration and email-quota abuse exposure temporarily. Existing quotas, verification, collision checks, workspace isolation, CSRF, trusted proxy and session protection remain mandatory. No additional abuse protection is implemented here.

**Feature 4.2 — Registration Security & Abuse Protection is the immediate next feature after Feature 4 deployment, before any other backlog feature, including Feature 6.** See [scope](../feature-4.2/REGISTRATION-SECURITY.md). Deferred Focus current-state return optimization and SSE/WebSockets remain deferred.

Privacy/Terms approval is a product-owner decision, not legal-compliance certification. Owner-reported domain/mail tests are accepted without repeating live provider calls. Google audience/consent configuration and operational support/monitoring remain operator responsibilities; no independent new evidence is claimed.

## Backup blocker — no unsafe substitute

[OPERATIONS.md](../deployment/OPERATIONS.md) explicitly requires a reviewed **production-only** operator runner. The existing atlas-cli backup command is tied to local-to-Atlas migration proofs/previews and collision checks; migration is already complete and must not be replayed. Existing capture/encryption/decryption/local-restore helpers are reusable building blocks, not that operational command. No suitable approved production-only runner was found in the repositories or accessible private runner inventory; an older synthetic-test artifact directory was inaccessible and was not opened or changed.

Consequently **no fresh backup, new key, checksum or restore-integrity PASS is claimed**. No production connection or access validation was attempted. Historical migration backups remain preserved but do not cover latest production work. A workspace JSON export also omits account credentials, social and operational control records and cannot satisfy this gate.

Before release, separately prepare/review an operator runner using existing helpers: production-scoped temporary read access; existing Atlas host/database and AUTH_DATABASE_ID plus marker UUID/body pinning; consistent production-only snapshot of all durable research/authentication/workspace/social/control records and catalogs/indexes; explicit transient-session/token/rate-limit exclusion; new restricted ignored evidence and separately protected key directories; AES-256-GCM encryption, checksum/authenticated decryption and exact BSON/index restore verification in a newly owned local rehearsal namespace. Preserve live data, old backups and keys; do not sign migration approvals or reuse migration execution. Record snapshot timing and legitimate subsequent activity. The accepted local-only recovery exception remains; no off-host verification is claimed.

Do not release until that evidence is PASS and sufficiently fresh for the actual operator window. Persistent restore, destructive compensation or a real rollback needs separate approval.

## Exact future configuration bundle — approved, not applied

Apply to Render phd-quest-api only during the separately approved release:

```text
AUTH_REGISTRATION_MODE=open
AUTH_EMAIL_FROM=PhD Quest <notifications@send.phd-quest.com>
```

Delete AUTH_BETA_EMAILS and AUTH_RESEND_TEST_RECIPIENT entirely. Apply the mode/sender/removals together; stale nonempty restrictions fail validation. Keep AUTH_EMAIL_PROVIDER=resend and the existing tested API key. The blueprint intentionally remains closed; changing documentation is not a dashboard update or an instruction to resync defaults.

Preserve every other production value, especially AUTH_MONGODB_URI (existing phd_quest_auth_production), AUTH_DATABASE_ID, AUTH_ENCRYPTION_KEY, AUTH_RATE_KEY, AUTH_PROXY_SECRET, Google client/secret/callback, origins, NODE_ENV, APP_RUNTIME_MODE and Render PORT. Never copy synthetic acceptance flags, local keys or Mailpit configuration.

Origin: https://phd-quest.pages.dev. Google authorized JavaScript origin is the same; login and explicit linking share https://phd-quest.pages.dev/api/auth/google/callback. No domain/callback correction is needed.

Pages production bindings stay PHDQ_DEPLOYMENT_ENV=production, PHDQ_PUBLIC_ORIGIN=https://phd-quest.pages.dev, PHDQ_API_ORIGIN=https://phd-quest-api.onrender.com. Keep encrypted PHDQ_PROXY_SECRET matching Render; preview API isolation remains unchanged. No frontend environment change is required.

## Exact future publication / deployment order

These are instructions, not actions performed during closure. In each canonical repository, after separate push/PR approval:

```sh
git switch main
git status --porcelain
git fetch origin
git merge-base --is-ancestor origin/main main
git log --oneline origin/main..main
git log --oneline --left-right origin/production...main
git diff --stat origin/production...main
git push origin main
gh pr create --base production --head main --title "Release Feature 4 and authenticated synchronization" --body-file <reviewed-release-description-file>
```

Require clean status, a zero ancestor-check exit code, reviewed remote divergence and an outgoing secret/private-artifact review. Stop on unexpected remote changes; do not force-push/rebase shared history or reset production. Include the accepted unreleased Features 3.13–3.15 and Feature 4 commits, not only this closure commit. Retain the already deployed Phase A protections.

1. Obtain fresh backup PASS, record currently deployed frontend/backend commit IDs and preserve the current Render environment privately. Verify existing Atlas identity, capacity and grants read-only in the approved window. No migration or research initialization.
2. Review and separately approve merging the **backend** PR first. Render auto-deploy is off: manually deploy the approved production revision. Build: npm ci --include=dev && npm run build; start: npm run start:prod; health path: /api/health. Startup may create permitted additive collections/indexes; no destructive conversion/backfill. Ensure the role permits the existing documented DDL and transactional CRUD.
3. For initial backend verification retain the existing valid admission settings (or a separately approved validated closed/verified-sender bundle). Check direct and Pages-proxied health and existing-account access. Do not expose the open mode to an older backend: its validator rejects open. Do not enable open during a rollout with mixed incompatible backend revisions.
4. After backend/API compatibility is confirmed, separately approve the **frontend** merge. Pages production Git integration may deploy immediately on merge: keep that merge gated until backend readiness. Build: npm ci --include=dev && npm run build; output: dist/phd-quest/browser; Node 24.22.3, unchanged Functions/proxy/bindings.
5. After both approved revisions are healthy, apply the exact approved Render configuration bundle above and perform its required restart/deploy. Preserve all other values. Confirm startup validation/health before inviting new users. Activation timing and this restart are separate execution approvals, not performed now.
6. Record a short real-owner smoke check: health through Pages/direct Render, existing login and preserved research/Focus, public policies, scoped social reads/actions and notifications. A separately approved controlled new signup should verify delivery/verification and account isolation. Never use copied sessions or production test mutations without authorization. Monitor rate limits, worker/outbox/provider failures and quotas; do not replay ambiguous mutations.
7. Record exact deployed/remote hashes and release acceptance. Begin Feature 4.2 next, after deployment acceptance.

## Emergency closure and rollback

For registration abuse: set AUTH_REGISTRATION_MODE=closed, keep AUTH_BETA_EMAILS absent, preserve the verified sender and all secrets, and apply the Render restart/deploy. Existing-account login continues (B4 policy integration PASS). This is an admission switch, not instantaneous dynamic configuration or a universal email-off switch; existing verification/recovery/social traffic can continue.

Prefer a compatible forward fix. If necessary roll the frontend back first to its recorded compatible revision while retaining the new backend protections; gate automatic Pages deployment and inspect the exact API diff. Never roll an older backend onto open-mode configuration: close admission first and validate the candidate.

An arbitrary old backend may refuse new collections even when empty, or reject flexible roadmap/resource/Focus-break/social records and new rate-group fields after writes. Earlier accepted V1/V2 exports are not downgrade guarantees. Do not delete fields/collections, strip break metadata, undo research or drop indexes to force startup. Only an explicitly reviewed backend compatible with the current catalog/data may be redeployed; otherwise keep the service controlled for a forward fix. Code rollback does not undo emails, accounts, scores or subsequent research.

Never restore historical local/migration snapshots over current production. Full data recovery requires a fresh snapshot of current state, writer exclusion, verified isolated restore, reconciliation of post-backup activity and separate approval. Preserve original databases, MongoDB volume, provider secrets, recovery artifacts and separate keys throughout.
