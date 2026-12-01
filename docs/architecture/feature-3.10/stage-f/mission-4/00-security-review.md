# Mission 4 - Security review and local integration

> Current runtime and retirement details are superseded by the user-authorized [final consolidation](../../FINAL-CONSOLIDATION.md). Earlier snapshots/results below remain dated evidence.

**2026-12-01: READY FOR FINAL ACCEPTANCE AND PUSH APPROVAL.** The user explicitly approved Phases 2-3; canonical branches fast-forwarded and approved configuration changes were committed locally. Mission 3 and its 15 user-validated checks remain closed. Daily application http://localhost:4300 stays on its accepted image/worktree. No research/account writes, service restarts, runtime handover, migration replay, worktree removal or push occurred.

## Decisions and existing evidence

Retain [ADR-01 through ADR-10](../../09-architecture-decision-records.md): opaque revocable sessions, explicit identity linking, mandatory workspace scope, user/workspace activity, deny-by-default authorization, fenced transactions and separate portable/operational recovery. No implicit legacy fallback, account adoption or migration on startup.

| Original findings | Accepted local resolution / remaining boundary                                                                                                                                                 |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A-01 to A-07      | Stages B-D and F verify authorization, scoped export/restore/foreign references/indexes, revisions, timers and identity-preserving migration. No global restore or source adoption is exposed. |
| A-08              | Stage E generation isolation and logout/account-state clearing; Mission 3 user validated both-account separation and return to the permanent account.                                          |
| A-09              | Historical timezone/activity preserved without rebucketing.                                                                                                                                    |
| A-10              | Local exact origins, CSRF, fixed Google callback, loopback cookies and untrusted forwarding rejection implemented. Public HTTPS/cookie/proxy proof deferred.                                   |
| A-11, A-17        | Auth image uses explicit copy stages and non-root execution. Legacy root Docker/startup documentation remains an integration task; no cloud packaging approval.                                |
| A-12              | Existing bounded hashing/body/pool behavior retained. Selected-tier capacity and provider limits require Feature 3.12 validation.                                                              |
| A-13              | Marked auth database only; no startup/login/GET research seeding. Startup still ensures collection/index definitions: production least-privilege provisioning remains deferred.                |
| A-14              | Personal active OWNER only; unsupported shared roles/types remain denied.                                                                                                                      |
| A-15, A-16        | Minimal public liveness, sanitized errors/events and no-store responses retained. Production readiness/retention require later review.                                                         |

This reconciles the [original findings](../../10-findings-and-open-decisions.md) with later accepted evidence; historical stage reports are not rewritten as current status. No new dependency advisory audit or public-deployment security certification is claimed.

## Publication inspection

Read-only review covered canonical/feature tracked blobs and every outgoing reachable history blob: **644 backend and 374 frontend blobs** at the pre-documentation tips. Exact comparisons used local provider/key material, protected account identifiers and actual recovery/signing keys in memory; selected credential formats and sensitive/generated paths were also checked. No credentials, private IDs, private recovery files or raw evidence were found in those reviewed blobs. Git ignores the actual local environment and private artifacts; auth Docker context excludes them. The current auth image has no host mounts and copies only application dependencies/build output.

The contact in `infra/validation/PHASE1.5.md` was redacted from the current report in `82a03cd`. It remains in already-published history; standard author metadata/shared history were not rewritten. No credential exposure is inferred from this contact. Screenshot provenance is accepted synthetic Stage E evidence, not fresh OCR of every image. Final canonical outgoing blobs/messages are scanned separately; recheck after any future commits before push approval.

Authenticated build/launcher/Docker defaults, removed legacy Compose services/frontend proxy/container startup, Mailpit opt-in and restricted byte-identical ignored configuration transfer are implemented. MongoDB definition, domain/auth/ownership source, migration safeguards and lockfile versions are unchanged. Canonical source verification does not imply a rebuilt live image or frontend handover.

## Accepted limitations

- Local-only encrypted recovery explicitly accepted; no off-host transfer/read-back verified. Leave `D:\PhD\recovery` unchanged.
- Earlier Docker/Mailpit exception remains accepted: 53 affected synthetic emails missing and the historical control revision change are not exact-preservation passes. Do not reinvestigate or reconstruct them.
- Firefox/WebKit and specific assistive-technology sessions remain unevidenced. Separate Google signup was subsequently user-confirmed in Mission 3; the earlier Stage E pending note is historical.
- Local MongoDB lacks authentication; the app is loopback-only and production startup is refused. Resend remains development-only and restricted to one configured recipient. Owned sender/domain, TLS, least privilege, ingress/cookies/CSRF, capacity, operational backup retention and deployment testing remain **Feature 3.12 prerequisites**.

See [integration results](01-repository-integration-plan.md), [verification](03-verification-and-preservation.md) and [acceptance matrix](04-synchronization-and-acceptance.md). These limitations do not authorize cloud exposure or push.
