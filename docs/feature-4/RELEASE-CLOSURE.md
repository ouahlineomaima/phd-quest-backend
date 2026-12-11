# Feature 4 / Feature 4.1 — final local release closure

11 December 2026. **Closed locally; production release not executed.** The owner approves B4 verification, all 9 B5 manual checks and the Privacy/Terms wording. The owner reports a successful current production research export and accepts its limited recovery coverage temporarily for this release. Full operational backup tooling is deferred. Local production-history merges into main, commits, main pushes and PRs targeting production are authorized. PR merges, deployment, hosting configuration changes and database access remain prohibited.

## Acceptance and review

| Evidence                                                      | Status                                                                     |
| ------------------------------------------------------------- | -------------------------------------------------------------------------- |
| B4 affected frontend results                                  | PASS, 57                                                                   |
| B4 affected backend results                                   | PASS, 26, including parent tests                                           |
| Backend and frontend builds                                   | PASS, once each during B4                                                  |
| Isolated integrated browser scenario                          | PASS                                                                       |
| B5 manual acceptance                                          | PASS, 9/9 — user validated                                                 |
| Public Privacy and Terms wording                              | APPROVED — owner                                                           |
| Resend sending domain and outgoing delivery                   | PASS — owner reported                                                      |
| Cloudflare Email Routing and incoming support delivery        | PASS — owner reported                                                      |
| Fresh encrypted production backup / integrity / separate keys | DEFERRED ? owner accepts temporary research-only coverage                  |
| Owner-reported current production research export             | ACCEPTED ? successful export reported; integrity not independently checked |
| Current production database/access inspection                 | NOT EXECUTED                                                               |
| Main push and PR creation                                     | AUTHORIZED ? no PR merge or deployment                                     |
| Deployment and open-mode activation                           | NOT EXECUTED / NOT AUTHORIZED                                              |

Reuse [B4](../feature-4.1/PHASE-B4.md), the accepted Phase A 25/25 local and 13/13 production checks, and previous Feature 4 evidence. No regression campaign, build, browser scenario or provider test was repeated during closure. No URL correction or application behavior change was needed.

Final review covers integrated auth policies, recovery/coordination, conditional durable victory claims, public policies and Help, tests and synthetic tooling. New private fixture passwords/keys are generated into ignored restricted files; tracked test values are synthetic examples, not operator credentials. No private config, backup, recovery key, research export, generated build or dependency artifact is included. High-signal scans and final staged-path/content review supplement the source diff review; this is not a guarantee of absence of every possible secret.

Help & Guide remains consistent: conditional open registration, mandatory verification, public legal/contact links, silent social refresh, cooldown recovery and continued authoritative timers. No new workflow was introduced during closure, so no in-app content change was necessary.

## Accepted risks and next priority

The owner explicitly accepts the documented distributed-registration and email-quota abuse exposure temporarily. Existing quotas, verification, collision checks, workspace isolation, CSRF, trusted proxy and session protection remain mandatory. No additional abuse protection is implemented here.

**Feature 4.2 — Registration Security & Abuse Protection is the immediate next feature after Feature 4 deployment, before any other backlog feature, including Feature 6.** See [scope](../feature-4.2/REGISTRATION-SECURITY.md). Deferred Focus current-state return optimization and SSE/WebSockets remain deferred.

Privacy/Terms approval is a product-owner decision, not legal-compliance certification. Owner-reported domain/mail tests are accepted without repeating live provider calls. Google audience/consent configuration and operational support/monitoring remain operator responsibilities; no independent new evidence is claimed.

## Backup blocker — no unsafe substitute

The owner reports successfully exporting the current production research backup through Settings ? Backup & recovery and explicitly accepts its limited coverage for this release. This supersedes the earlier full-backup publication blocker. No backup file was accessed, validated, restored or uploaded by this operation; its time, storage, checksum, encryption and restore integrity are not independently verified. No new recovery keys or production database connection were created.

The workspace export is not full operational recovery. It omits account credentials/Google identities, sessions/action tokens/rate limits, social data/outbox and operational database controls, as documented by the current export contract. It cannot recover those records or justify database-wide rollback. Historical migration backups and all existing local databases/keys/artifacts remain preserved but are not current production recovery evidence. Subsequent legitimate activity can fall outside this export.

**Temporary exception: accepted by the owner for this release only.** Full production-only snapshot/encryption/isolated-restore tooling remains deferred, not PASS and not implemented. Do not run migration preview/backup/transfer as a substitute or expand an app export into a full-account claim. The earlier local-only recovery exception also remains; no off-host verification is claimed.

Future full operational backup preparation must reuse reviewed identity/snapshot/encryption/rehearsal helpers with scoped access and separately protected keys. Any real data restoration, destructive compensation or rollback requires a separately approved recovery plan. This exception does not authorize production access or deployment. Feature 4.2 remains the immediate post-deployment priority; deferred backup tooling is not silently added to its implementation scope.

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

## Recorded production rollback references

- Backend: `f13bc71b1829e51edc0e7205b0cc5f1b7f563d31`, containing approved Phase A `e7afa9bd936c17d870e0d3d49892d5b457d235da`.
- Frontend: `236cfbfdb6c9ce9e1cc4458a310c936b3278a182`, containing approved Phase A `cb37eb74440c1c09a45bd749d08a708f599adae0`.

These are the owner-accepted deployed Phase A baselines and freshly fetched unchanged production heads. No new running-service revision or database query was made. They are reference points, not proof that an older backend can read new data after deployment. See the rollback restrictions below.

## Exact future publication / deployment order

These are operator reference commands; this publication performs only authorized Git/PR operations. The deployment steps remain unexecuted. In each canonical repository, push/PR publication is now authorized; PR merge and deployment remain separately gated:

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

1. Retain the owner-reported current research export and accepted limited-recovery exception. Record the production revision references below; preserve existing configuration privately during the separately approved deployment window. Full operational backup integrity remains unverified/deferred. No migration, database inspection or research initialization is authorized during publication.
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
