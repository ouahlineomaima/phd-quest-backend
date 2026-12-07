# Repository workflow

After each completed and validated semantic unit, review changes, run relevant checks, stage only related files, create a descriptive Conventional Commit, locally. Continue development on main with local commits. Push only with explicit user approval; working authentication is not publication authorization. Do not create production PRs, merge or deploy until the user explicitly approves those actions. If authentication is unavailable, continue development without repeated authentication attempts or requests for credentials. Report every local commit hash and any push result. Keep frontend and backend commits separate. Never commit secrets, databases, backups, dependencies, build outputs or temporary files. Do not force-push, rewrite remote history, or amend pushed commits without explicit authorization. If a push fails, retain the local commit and report the failure. Fix failing checks before committing. Stop at the requested phase.

Canonical shared development configuration is in infra/. Preserve the existing external volume phd-quest_mongo_data and the rs0 replica set. All feature modules must follow the api/controllers, api/dtos, business/services, persistence/models, persistence/enums, persistence/interfaces, persistence/repositories convention documented in README.md.

## Help & Guide maintenance

Every feature, bug fix and UX change requires a Help & Guide impact assessment against the actual application, including API contracts and backup compatibility. Update affected in-app instructions, workflows, examples and AI agent prompts in the same implementation cycle. Every implementation report must state **Help & Guide impact** and list documentation updated, or justify why no update is necessary. Do not document unsupported/deferred functionality as available.

## Current release policy

Feature 3.13 is closed locally. Production deployment is intentionally deferred. Continue development on main; do not create production PRs or deploy until explicit approval. This policy also requires explicit approval before pushing local commits.
