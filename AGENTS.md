# Repository workflow

Review completed changes and run relevant checks. Continue development on main, keeping changes uncommitted until the user explicitly approves a commit. Do not automatically stage or commit after an implementation or refinement prompt; related refinements may be grouped into a meaningful Conventional Commit after approval. Commit, push, PR creation, merge and deployment each require explicit user approval; working authentication is not authorization. When committing is approved, stage only related files and keep frontend and backend commits separate. Never commit secrets, databases, backups, dependencies, build outputs or temporary files. Do not force-push, rewrite remote history or amend pushed commits without explicit authorization. Fix failing checks before an approved commit, report resulting commit hashes and any publication result, and stop at the requested phase.

Canonical shared development configuration is in infra/. Preserve the existing external volume phd-quest_mongo_data and the rs0 replica set. All feature modules must follow the api/controllers, api/dtos, business/services, persistence/models, persistence/enums, persistence/interfaces, persistence/repositories convention documented in README.md.

## Help & Guide maintenance

Every feature, bug fix and UX change requires a Help & Guide impact assessment against the actual application, including API contracts and backup compatibility. Update affected in-app instructions, workflows, examples and AI agent prompts in the same implementation cycle. Every implementation report must state **Help & Guide impact** and list documentation updated, or justify why no update is necessary. Do not document unsupported/deferred functionality as available.

## Current release policy

Feature 4/4.1 final local closure and B5 manual acceptance are approved. Follow docs/feature-4/RELEASE-CLOSURE.md: production backup remains blocked on suitable reviewed tooling; no publication/configuration change/deployment is authorized. Final local release commits are explicitly approved; subsequent work stays uncommitted until its own approval.

The owner temporarily accepts the documented open-registration abuse exposure for the planned Feature 4 release. Feature 4.2 — Registration Security & Abuse Protection must follow Feature 4 deployment immediately, before every other backlog feature, including Feature 6. This acceptance does not authorize deployment or activation. Preserve existing controls and the closed-mode emergency admission switch.

Features 3.13, 3.14, 3.15 and Feature 4 are closed locally. Production publication and deployment remain deferred. The Feature 4 closure brief authorizes its separate local frontend/backend commits only; it does not authorize a push, PR, merge, provider configuration or deployment. Continue development on main with subsequent changes uncommitted until explicit commit approval. Preserve the Feature 6 event-driven notification backlog.
