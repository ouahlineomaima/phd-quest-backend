# Mission 3 implementation

Stage D Mission 3 implements D5/D6 on the existing `feat/auth-stage-b` branch and `phd-quest-auth-stage-b` worktree, starting clean at `cfbee72`. It reuses Missions 1–2's actual scoped providers, authorization fences, workspace revisions, typed backup remapping and import proofs.

## Explicit independent journeys

`GET /api/research/initialization` reports initialization intent without writing. `POST` to the same path explicitly initializes a verified active PERSONAL workspace OWNER's journey. It uses the existing `ROADMAP_UPDATE`, `SKILL_INITIALIZE` and `ACHIEVEMENT_EVALUATE` grants together; no permission or role framework was added.

One `ResearchWriteService` transaction installs the unchanged 13-level roadmap including Preparation Camp, six starter skill categories/24 zero-proficiency skills and eight locked achievement definitions. Fresh journeys contain no plans/tasks/goals/meetings/focus, XP, streaks, completed checkpoints, evidence or unlocks. Existing components and customizations are preserved. The historical additive Preparation Camp operation is explicit, scoped and tested; it never runs on startup.

Initialization intent lives in the existing workspace `_application_control` record. Full restore records restore intent in the same transaction as replacement, including for empty backups. Later initialization cannot silently repopulate such a workspace. There is no new collection or backup schema version. Repeated/concurrent requests retain existing research and unique identities; failures roll back content, intent and revision.

The former skill initializer's business body now runs either through its guarded explicit route or inside the shared journey transaction. The two deferred initialization regression bodies are enabled and passing. Obsolete repository startup invocations were replaced with authorized scoped commands.

## Complete isolated backend

`AuthenticatedResearchModule` explicitly registers the verified research controllers with `ResearchPersistenceModule`; it never imports legacy `AppModule`. The existing backend on port 3100 now serves the complete protected research surface. Its physical collection/index setup accepts only the exact marked `phd_quest_auth_dev` database or owned UUID `auth-test` databases. It creates persistence structures, not journeys. Production, real databases, unrelated collections and missing/mismatched ownership markers remain refused.

The route audit reconciles all 80 Stage A routes: 78 remain (including minimal health), while the two operator-only objective migration routes remain unregistered. Twenty-one approved additions comprise 17 auth routes, current workspace, two journey initialization routes and timer discard. The actual Express router matches the expected **99 endpoints: 80 research, 17 account/session, current workspace and minimal public health**, with no unexpected routes.

Research mutations retain transactional authority checks, exact trusted Origin/JSON/request-header/session-CSRF requirements and optimistic versions where applicable. Cross-site fetch metadata also rejects mutation. CORS explicitly supports PATCH, DELETE and If-Match. Auth requests retain their 8 KiB limit; research requests use the bounded backup envelope. Errors remain sanitized. No authentication frontend or account-switch UI is implemented.

## Verification and local runtime

The Mission 2 runner is extended with `--full` (`npm run test:research-isolation:mission3`) to cover the remaining relevant legacy backend runners. Their business assertions now use actual authenticated owned databases and typed portable identity comparisons. Requested legacy UUID targets still refuse nonempty databases, and actual mutation namespaces retain auth-test ownership-marker safeguards. Test-only migration composition remains separate from the ordinary runtime.

Read-only original-app browser checks block every mutation request. Native browser authentication/CSRF/CORS/timer checks use a disposable database. The existing isolated auth backend image/container was rebuilt/refreshed. Concurrent build/test memory pressure OOM-killed the original frontend; the user approved starting the same container, and read-only browser checks passed after recovery. Original backend, MongoDB and Mailpit were not restarted. The incident and exact preservation evidence are recorded in [verification](02-verification-report.md). No dependency, persistent database/service, frontend source change, real migration, merge or push was added. See the [Stage E handoff](03-stage-e-handoff.md).
