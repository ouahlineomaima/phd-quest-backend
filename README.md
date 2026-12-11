# PhD Quest backend

**Feature 4 is closed locally: all 43 original checks, 14 refinements and 22 final manual checks passed (user validated).** See [final acceptance](docs/feature-4/FINAL-ACCEPTANCE.md) and [production release plan](docs/feature-4/RELEASE-PLAN.md). Normal local UX demo is restored on 4200/3000; the social acceptance dataset is retained. Publication and production rollout require separate authorization.

[Feature 3.13 isolated UX/UI demo](docs/feature-3.13/UX-DEMO.md): use `npm run ux:start`
for synthetic review data on 4200/3000; the ordinary launcher remains pinned to preserved research.

**Feature 3.13: all ten UX/UI reviews are accepted locally.** See
[backend compatibility/acceptance](docs/feature-3.13/FINAL-ACCEPTANCE.md) and the
[production upgrade and rollback runbook](docs/feature-3.13/UPGRADE.md).
No production conversion or deployment was performed by closure.

[Production operations and hosting settings](docs/deployment/PRODUCTION.md) — **Feature 3.12 is completed and user accepted.** [Closure and migration acceptance](docs/deployment/RELEASE-STATUS.md), [backup/recovery and future development](docs/deployment/OPERATIONS.md).

A research workspace for planning a PhD and recording progress. NestJS 11, Mongoose 8 and MongoDB 8 run on Node.js 24 (`^24.15.0`; `.nvmrc` selects the 24.x line). The sibling [Angular frontend](https://github.com/ouahlineomaima/phd-quest-frontend) uses the same supported runtime. The application uses email/password and Google authentication, revocable sessions and workspace-scoped research. **https://phd-quest.pages.dev is the authoritative daily research application**, backed by Render and Atlas `phd_quest_auth_production`. Local ports 4200/3000, database `phd_quest_auth_dev` and ignored development configuration remain preserved; local data is a separate recovery/development snapshot, not a source to replay over production.

## Features and boundaries

- Manual Sunday-start plans, objectives and tasks, atomic workload budgets and safe import merging; stable task identities, completion/reopening and exactly-once XP.
- Daily activity, streak history, achievements and read-only dashboard summaries.
- Goals connected to tasks across weeks, and goals connected to roadmap checkpoints.
- Independent Level 0 Preparation Camp and configurable research years/levels (the default has twelve research levels); guarded management and manual progression.
- Shared manual-control task/Focus timer, timestamp-based recovery, corrected durations and explicit exactly-once task-time application.
- Supervisor profiles, meeting notes, preparation/follow-up actions and linked research activity.
- Research Skill Tree, prerequisites, manual proficiency/history, evidence and targeted readiness.
- Flexible-roadmap workspace backups with an updated reader for V1/V2 files, validation previews and atomic restore; JSON plan/roadmap imports.

Task identities are `weekId:taskId`. Derived progress never substitutes for manual goal completion, checkpoint validation, proficiency confirmation or meeting-action status. Focus application, skills and meeting actions do not automatically complete weekly tasks or award XP.

## Preserved local development configuration

The original canonical backend/frontend repositories retain the authenticated local configuration on ports 3000/4200. The local backend was stopped for cutover; keep it stopped as a research writer. Preserve MongoDB, `phd_quest`, `phd_quest_auth_dev`, the external volume and ignored provider settings. Use owned disposable databases for testing. See [operations](docs/deployment/OPERATIONS.md) before intentionally resuming local development, and [historical consolidation](docs/architecture/feature-3.10/FINAL-CONSOLIDATION.md). Keep the Node executable under this repository's ignored `.artifacts/tools` directory.

Use Node 24.15+ within 24.x and the existing lockfile. For canonical build/configuration verification:

```powershell
npm ci --no-audit --no-fund
npm run build
npm run auth:local:check
```

The check reads ignored infra/.env.auth and prints validity only; it opens no database or provider connection. Preserve the existing file byte-for-byte. Never overwrite it from an example or regenerate keys. For a new local setup only, use [the auth example](infra/.env.auth.example) and configure secrets locally. No credentials belong in Git or the frontend.

After separately deciding on a local development data policy, `npm start` (also `start:dev`/`start:auth`) uses the authenticated development launcher. Do not start a duplicate while 3000 is occupied. It refuses legacy variables, conflicting mode/database/origin/port/provider values, missing secrets and production mode. Render uses the separate `npm run start:prod` launcher with its existing production environment. The legacy entrypoint remains disabled. No `.env` fallback, migration, research seeding or source adoption runs from either startup path.

Canonical Compose is split: [infra/docker-compose.yml](infra/docker-compose.yml) retains MongoDB only; [infra/docker-compose.auth.yml](infra/docker-compose.auth.yml) defines authenticated API 3000 with optional Mailpit. Root Dockerfile uses the explicit-copy non-root auth recipe. Both applications use native Node processes from their canonical directories; MongoDB stays in its existing container. Do not start a duplicate Docker API on 3000. See [infra guidance](infra/README.md) before any lifecycle operation. Never remove the external phd-quest_mongo_data volume or start legacy unauthenticated entrypoints.

The host launcher fixes APP_RUNTIME_MODE=auth-dev, NODE_ENV=development, AUTH_PORT=3000, AUTH_PUBLIC_ORIGIN/AUTH_ALLOWED_ORIGINS=http://localhost:4200 and the loopback phd_quest_auth_dev rs0 URI. The existing Docker definition uses mongodb:27017 for that same database. Local Google login/linking share http://localhost:4200/api/auth/google/callback. Local provider secrets, sender, recipient restriction and encryption/rate keys remain in infra/.env.auth. Production is refused by this development launcher; the separate [Render configuration](docs/deployment/PRODUCTION.md) uses independent secrets and Atlas.

## Architecture and API

```text
src/modules/<feature>/
  api/controllers/             HTTP endpoints and headers
  api/dtos/                    input validation and response contracts
  business/services/           domain rules and transaction coordination
  persistence/repositories/    private Mongoose models, projections and queries
  persistence/models/          persisted schemas
  persistence/interfaces/      stored and resolved domain types
  persistence/enums/           canonical serialized values
src/database/                  connection, shared write guard and edit versions
src/common/                    validation, calendar, origin boundary and safe diagnostics
```

HTTP routes use `/api`. Main groups are `/health`, `/weekly-plans`, `/gamification`, `/goals`, `/roadmap`, `/achievements`, `/dashboard`, `/focus-sessions`, `/supervisors`, `/supervisor-meetings`, `/research-skills` and `/backup`. Focus history is paginated; list contracts for skills/meetings remain compatible. Summary/detail reads use targeted projections or aggregation where useful; see [performance measurements and audit closure](docs/STAGE4.md).

See [flexible roadmap identities, commands, compatibility and explicit migration](docs/feature-3.13/FLEXIBLE-ROADMAP.md) for the current roadmap model. Existing research is never upgraded at startup.

Existing Skill/category, Supervisor/Meeting, action and evidence mutations require the version originally loaded: `If-Match: "<editVersion>"` (actions expose the parent's `meetingVersion`). Missing versions return 428, malformed versions 400 and stale versions 409 `STALE_RECORD`. Clients retain their draft and require explicit discard/reload; they must never retry automatically with a new token. Restore rotates editor tokens.

Research routes require authenticated sessions, explicit workspace permissions and scoped queries. Mutations also require trusted Origin, JSON and the authentication/CSRF headers; authentication is not replaced by the browser boundary. Public errors and auth events omit credentials and private content.

Dashboard, roadmap and achievement GETs are read-only. Eligibility is evaluated within guarded commands; `POST /api/achievements/evaluate` with `{}` explicitly reconciles older eligible awards. Startup initialization hooks may advance the operational write revision separately from ordinary reads.

## Backup and historical links

Version-1 backups retain the six original sections and accept newer optional `focusSessions`, `supervisors`, `supervisorMeetings`, `skillCategories`, `researchSkills` and `skillTreeState` sections. Omitted optional sections initialize empty. Restore verifies types, references, timezone, digest and workspace revision, requires `REPLACE ALL DATA`, and atomically replaces data with rollback on failure. Export the current workspace before a restore you intend to perform. Test restores must use owned disposable databases.

Checkpoint associations use immutable `checkpointIdentity` UUIDs as well as public level/checkpoint keys. Roadmap replacement creates new identities. Replaced links remain unavailable; identity-less legacy links remain explicitly unverified until the user removes/saves/relinks them. No migration guesses historical identity, and no GET assigns identity or changes progress.

## Verification

```powershell
npm run build          # Canonical authenticated TypeScript output: dist-auth
npm run test:startup   # Changed launcher/defaults/legacy refusal only; no database
```

Use [the verification guide](docs/VERIFICATION.md) for accepted auth/isolation tests and historical domain suites. Do not run database tests against persistent databases or repeat whole corpora for configuration-only work. Existing lockfiles and dependency versions are retained. Migration remains a separate operator CLI with explicit signed approval; never add it to startup, install scripts or CI.

## Migration, recovery and integration

Mission 3 migrated research without changing root/embedded identifiers or historical rewards; both actual accounts/two workspaces and the additional preexisting user were preserved. [Mission 3 acceptance](docs/architecture/feature-3.10/stage-f/mission-3/02-authorization-status.md) records all 15 user-validated checks. Subsequent legitimate research changes the historical migration baseline and can invalidate guarded compensation eligibility. Never replay migration or restore an old authenticated snapshot over later work.

Retain original phd_quest, the external volume, stopped legacy writers and all protected recovery evidence. Local-only encrypted recovery was explicitly accepted; no off-host verification is claimed and D:\PhD\recovery remains untouched. The accepted Docker/Mailpit exception includes missing synthetic emails; no exact preservation is claimed. Keys remain separate from the archive. Real rollback needs separate approval and successful guards. See [recovery evidence](docs/architecture/feature-3.10/stage-f/mission-3/01-recovery-and-authorization-gate.md) and [Mission 4 status](docs/architecture/feature-3.10/stage-f/mission-4/04-synchronization-and-acceptance.md).

## Feature references

[Resource Manager backend](docs/feature-3.15/RESOURCES.md) documents categories, URLs,
task/goal associations, additive weekly imports, optional backup sections and the
frontend handoff. Feature 3.15 is accepted and committed locally; production release
and real-data migration remain unauthorized.

[Feature 4 social backend](docs/feature-4/BACKEND.md), [API contracts](docs/feature-4/API.md)
and [verification](docs/feature-4/VERIFICATION.md) cover private friends, competitions,
aggregate statistics and durable notifications. Both implementations and
[local multi-account acceptance](docs/feature-4/LOCAL-ACCEPTANCE.md) are accepted;
[Feature 4 closure](docs/feature-4/FINAL-ACCEPTANCE.md) authorizes separate local commits.
Production rollout remains deferred.

[Activity API, historical coverage and Part 2 handoff](docs/feature-3.14/ACTIVITY-API.md)
documents the read-only Streak Calendar / Activity Heatmap backend. No Activity frontend
or production rollout is included in Part 1.

Unified Goals use optional strict Weekly/Monthly scopes and unrestricted Research scope in the existing collection. Legacy goals remain unrestricted; weekly objectives migrate explicitly with deterministic source mappings, preserved validation and no new rewards. Native planning uses one goal selector and atomic promotion/rescheduling review. Legacy JSON `objectives` remains the v1 transport for Weekly Goal titles. See the weekly-plan, research-progress and backup guides below for API and recovery policies.

[Weekly plans](docs/WEEKLY_PLANS.md), [task progress/XP](docs/TASK_PROGRESS.md), [connected research](docs/RESEARCH_PROGRESS.md), [roadmap import](docs/ROADMAP_IMPORT.md), [Focus](docs/FOCUS.md), [meetings](docs/SUPERVISOR-MEETINGS.md), [skills](docs/RESEARCH-SKILLS.md), [backup](docs/BACKUP.md), [concurrency/security](docs/STAGE1-SAFETY.md), [typed domains and identity policy](docs/STAGE2-ARCHITECTURE.md), [facades, diagnostics and accessibility](docs/STAGE3.md). Historical phase documents describe their executed scope; current commands are maintained in the verification guide.
