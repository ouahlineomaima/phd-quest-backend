# Feature 3.12 — Production deployment accepted

**Current release policy - 7 December 2026:** Feature 3.13 is closed locally, including the AI Agent Toolkit content refinement. Production deployment is intentionally deferred. Continue development on main; do not push, create production PRs, merge or deploy without explicit approval for those actions.

**Feature 3.13 update, 6 December 2026:** all ten reviews and refinements are accepted locally. See [final acceptance](../feature-3.13/FINAL-ACCEPTANCE.md). Publication, production preflight/backups, any explicit workspace upgrade and deployment remain separate unexecuted actions. The Feature 3.12 production record below remains historical evidence.

2026-12-02. The user accepts the completed deployment, security remediation, real-data transfer and **all eight final production manual checks**. **Production is the authoritative research environment.**

| Scope                                                                      | Accepted result                                                                   |
| -------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Feature 3.10 — authentication, workspace isolation, canonical repositories | COMPLETED                                                                         |
| Feature 3.11 — premium landing page and onboarding                         | COMPLETED                                                                         |
| Feature 3.12 — production deployment                                       | COMPLETED — USER ACCEPTED                                                         |
| Pages / Render / same-origin API proxy                                     | DEPLOYED; live integration passed by user confirmation                            |
| Final manual production checks                                             | 8/8 PASS — user validated                                                         |
| Google login and preserved research progress                               | Explicitly confirmed by user                                                      |
| New instrumented migration attempt                                         | COMMITTED AND POST-COMMIT VERIFIED                                                |
| Repository closure publication                                             | Authorized via `main` and PRs to `production`; merging/deployment remain separate |

The user did not provide separate descriptions for all eight manual checks; no missing details or independent reruns are invented. Automated evidence is reused in [verification](VERIFICATION.md).

## Authoritative application and migration receipt

- Daily application: **https://phd-quest.pages.dev** (Pages `phd-quest`).
- API: Render **phd-quest-api**, reached through the same-origin Pages Function; direct public health remains available.
- Database: Atlas **phd_quest_auth_production**, retaining its existing production identity and independent secrets.

The first real attempt failed without committing. Its original database exception remains unresolved; its journal, consumed authorization and recovery files are retained. Diagnostics were improved in **`f86a42b`**. Under new explicit approval, a fresh run with fresh encrypted source/destination backups and isolated restore verification invoked the guarded transfer **once**, receiving majority commit acknowledgement. Prepared/final signed receipts matched, and every imported BSON record passed post-commit comparison.

The accepted receipt baseline was **160 transferred records**: 3 users, 4 identities (2 password and 2 Google), 2 workspaces, 2 memberships, 148 research/history records and 1 workspace control. Credentials, Google issuer/subject values, ownership, relationships, XP, streak history, achievements and focus durations were preserved. Production identity was retained; source environment controls and transient authentication records were excluded. Source fingerprints and 34 earlier artifacts were unchanged, with no discrepancies. All receipt identifiers, signatures, manifests, credentials, raw records and encryption keys remain in ignored restricted storage, not public documentation.

These counts describe the verified migration moment. Production login and subsequent legitimate research change the baseline and can invalidate guarded compensation. Never replay the transfer, reuse consumed authorizations or restore an old local snapshot over production. Manual acceptance now supersedes temporary writer-suspension instructions from preparation; the local source backend remains stopped as a research writer.

## Security and accepted limitations

Compatible dependency fixes and the proxy cache-option correction are deployed and accepted. Latest recorded audits: **zero production-dependency findings in both repositories; zero total frontend findings; three moderate backend development-only findings** (`@nestjs/cli`, `glob`, `minimatch`) deferred because their complete fix requires incompatible major upgrades. Render's build installs development dependencies, so development-only classification does not claim physical absence from its filesystem. See [dependency findings](DEPENDENCY-SECURITY.md).

The initial restricted beta remains in force. Broader Resend recipient delivery needs an owned verified sender domain when the test sender is used. Unrestricted registration, expanded Google/provider consent/privacy readiness, availability/recovery guarantees, scheduled full-account backups and manual screen-reader testing remain deferred/unexecuted as applicable. No automatic or breaking dependency upgrades are authorized by closure.

The explicit **local-only recovery exception** remains accepted; no off-host verification is claimed. The accepted Docker/Mailpit exception does not claim exact preservation of affected test emails. Historical published author/contact information remains disclosed rather than rewritten. Preserve `phd_quest`, `phd_quest_auth_dev`, the MongoDB volume, ignored local/provider configuration, Node tools and all existing recovery artifacts. Temporary maintenance access retirement is an operator follow-up, not an unexecuted change presented as complete.

## Operations and publication

[Production configuration](PRODUCTION.md), [operations/runbook](OPERATIONS.md), [guarded transfer reference](RESEARCH-TRANSFER.md) and [failed-attempt diagnostic history](ATLAS-TRANSFER-DIAGNOSIS.md) cover deployment, backups, recovery and future development.

Closure publishes diagnostic improvements and sanitized documentation through both existing `main` branches and `main` → `production` PRs. No merge, force-push, history rewrite, new migration, research mutation, recovery deletion or additional deployment belongs to this operation. Exact commit/PR references and final synchronization are reported after GitHub verification. Feature 3.12 functional/data acceptance is closed; PR review remains a separate release action.
