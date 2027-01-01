# Repository workflow

Review completed changes and run relevant checks. Continue development on main, keeping changes uncommitted until the user explicitly approves a commit. Do not automatically stage or commit after an implementation or refinement prompt; related refinements may be grouped into a meaningful Conventional Commit after approval. Commit, push, PR creation, merge and deployment each require explicit user approval; working authentication is not authorization. When committing is approved, stage only related files and keep frontend and backend commits separate. Never commit secrets, databases, backups, dependencies, build outputs or temporary files. Do not force-push, rewrite remote history or amend pushed commits without explicit authorization. Fix failing checks before an approved commit, report resulting commit hashes and any publication result, and stop at the requested phase.

Canonical shared development configuration is in infra/. Preserve the existing external volume phd-quest_mongo_data and the rs0 replica set. All feature modules must follow the api/controllers, api/dtos, business/services, persistence/models, persistence/enums, persistence/interfaces, persistence/repositories convention documented in README.md.

## Help & Guide maintenance

Every feature, bug fix and UX change requires a Help & Guide impact assessment against the actual application, including API contracts and backup compatibility. Update affected in-app instructions, workflows, examples and AI agent prompts in the same implementation cycle. Every implementation report must state **Help & Guide impact** and list documentation updated, or justify why no update is necessary. Do not document unsupported/deferred functionality as available.

## User-facing copy and UX principles

- Design interfaces for end users, not developers.
- Do not expose internal business logic, accounting mechanics, implementation constraints or technical safeguards as routine explanatory text.
- Prefer concise, natural and action-oriented wording.
- Place detailed eligibility rules, accounting semantics and technical explanations in Help & Guide or contextual help.
- Keep essential validation messages, meaningful consequences, participation requirements and informed consent visible where decisions are made.
- Avoid redundant confirmations, notifications, labels and explanations.
- Review all newly introduced user-facing copy against these principles before completing any implementation.
- Apply these rules to all future features and modifications, not only the current task.

## Current release policy

Feature 11, Phases 11.1-11.3 and F11-D1-D4/D6: owner acceptance is complete (16/17 final manual checks; historical counts, units and dates rely on automated/browser evidence). Reviewed Feature 11 source, tests and documentation may be committed/pushed to main and proposed through main-to-production PRs. No merges, deployment, production access, configuration changes or real emails. Fresh full operational backup, matching startup/index tooling and backend-first deployment are owner prerequisites. F11-D5, D29-D32, achievements redesign and global competitions remain deferred. See docs/feature-11/RELEASE.md. This authorization does not extend to Feature 12.

Feature 10, Phases 10.1–10.4: owner acceptance is complete. Reviewed Feature 10 changes,
tests, documentation and these guidelines may be committed/pushed to main and proposed
through main-to-production PRs. Do not merge, deploy, modify production data/configuration
or send real emails. A full operational backup and backend-first deployment are required
before an owner-approved release. D29–D32 remain deferred; see docs/feature-10/RELEASE.md.
This authorization does not apply to future implementation work.

Feature 4.2 Phase D: Phase C and owner manual acceptance are approved. Review/sanitize, preserve production ancestry, commit on main, push main and create PRs targeting production; confirm mergeability and actual CI. Reuse accepted verification; only a specific CI failure permits necessary corrections/affected checks. No PR merge, deployment, production settings/database access or real-data cleanup. Automatic deletion stays disabled; activation requires appropriate recovery coverage and separate approval. Preserve all environments/data/recovery artifacts. See docs/feature-4.2/RELEASE.md. This publication authorization applies only to approved Feature 4.2 changes, not future work.

Feature 4/4.1 B4/B5 and the validated release candidates are approved. The owner accepts a temporary research-only production export instead of full operational recovery coverage for this release. Production-history merges into main, their local commits, main pushes and PR creation targeting production are authorized. PR merges, deployment, production settings and database access remain prohibited; see docs/feature-4/RELEASE-CLOSURE.md.

The owner temporarily accepts the documented open-registration abuse exposure for the planned Feature 4 release. Feature 4.2 — Registration Security & Abuse Protection must follow Feature 4 deployment immediately, before every other backlog feature, including Feature 6. This acceptance does not authorize deployment or activation. Preserve existing controls and the closed-mode emergency admission switch.

Features 3.13, 3.14, 3.15 and Feature 4 are closed locally. Current authorization covers repository publication only. Subsequent work remains uncommitted until separately approved; PR merge/deployment/activation each require explicit approval. Preserve the immediate Feature 4.2 priority and deferred Feature 6 backlog.
