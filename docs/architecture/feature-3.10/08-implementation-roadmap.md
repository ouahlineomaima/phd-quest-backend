# Implementation roadmap: Stages B–F

Historical Stage A proposal: later approved briefs refine the stage boundaries. Current Stage D is backend isolation/initialization/integration (D1–D6), Stage E is Authentication Frontend, and Stage F is Migration & Security Validation. The original proposed allocation below is retained for audit history; the approved [Mission 3 / Stage E handoff](stage-d/mission-3/03-stage-e-handoff.md) governs subsequent work. No historical heading authorizes real-data adoption or frontend work.

These stages are a proposal for subsequent explicitly approved work. No implementation, migration, publication or deployment is authorized by Stage A. Preserve the two repositories and current feature behavior. Develop and verify against owned disposable data; keep the existing real installation private and unchanged until its separately approved adoption window.

## Stage B — Identity and native authentication foundation

Scope: implement the documented User/AuthIdentity/AuthSession/AuthToken and supporting abuse-control stores; minimal Workspace/Membership identity foundations needed for unique personal-workspace reservation; password login, registration, verification, recovery, Google OIDC/linking, revocation, cookies, CSRF and safe auth errors/logs. No public research access is granted merely because login works. A reserved workspace may remain provisioning until Stage C installs scoped seeding and research persistence.

Expected new backend modules follow `modules/{auth,users,workspaces}` with api/business/persistence subfolders; memberships may be a focused workspace subdomain rather than a generic RBAC framework. Integrate session/permission infrastructure with `src/common/configure-api.ts`, `src/config/environment.ts`, `src/database/` and the existing safe diagnostics. Add only reviewed required dependencies, pin exact versions and test Node 24/CommonJS/native Argon2 compatibility. No Redis or separate auth server is justified. Auth flows use explicit endpoint allowlists and isolated test modules that do not run legacy research startup against unowned data.

Gate: complete identity/token/session/throttle/OIDC concurrency tests, hash resource bounds, strict DTOs, no secrets in logs/exports, stable failure recovery and one reserved personal workspace/membership per account. A's collection/query inventories must remain the source of C's scope coverage. Stage B does not authorize attaching the real research database or publicly exposing unchanged research controllers.

## Stage C — Workspace authorization and research persistence

Scope: enforce trusted workspace context, memberships, OWNER/personal-only permissions, authorization fences, workspace-scoped revisions and all query/reference/index changes. Replace global startup seeding with explicit clean workspace activation. Finish atomic provisioning of independent roadmap/locked achievements; preserve explicit starter Skill Tree initialization. Keep shared workspace types and other roles denied.

Expected affected files: every controller/DTO requiring authorization metadata; all 15 persistence query files cataloged in [01](01-current-architecture-inventory.md#query-coverage-and-enforcement-rules); feature service signatures, `database/application-write.ts`, `database/edit-version.ts`, `common/application-clock.ts`, root model schemas and module composition. Preserve raw lookup and aggregation scoping, including SkillsRepository's foreign-category lookup and checkpoint identity capture. Harden normal repository interfaces against optional/empty scopes and raw replace/upsert mistakes.

Implement scoped planning, all goal period/promotion/move paths, reward/activity/achievement queries, Focus lifecycle/application, roadmap replacement, skills, meetings and dashboard as coherent slices. Use the per-user active-timer invariant and scoped personal activity without deciding collaborative rewards. Keep backup restore/export and maintenance endpoints denied in any new public runtime until their scoped implementations pass Stage E; no transitional global fallback.

Gate: all 80 routes have an explicit policy, every query family has scope, two accounts with identical logical keys remain isolated, independent workspaces do not stale each other's previews, all existing transaction/history rules pass and permission revocation is valid through the write. No real ownership backfill yet.

## Stage D — Authenticated Angular application and account isolation

Scope: separate public/auth/onboarding/protected layouts; implement modern split-screen dark-first auth pages using existing visual identity, with light mode. Add account-state bootstrap, protected route UX, central credential/CSRF/401 handling and safe return URLs. Preserve the existing research Shell, timer controls and Feature 3.9.1 planning design. A premium marketing landing page remains Feature 3.11, not an incidental expansion of auth work.

Expected frontend impact: `app.routes.ts`, `app.config.ts`, `core/layout/shell.*`, new focused auth state/interceptor/guards, all API wrappers, FocusTimer/GamificationState, PlanningApi/Events, TaskCardDetailsState, toasts/theme, feature facades/reference stores and root editor/backup dialogs. Use authenticated generation boundaries and destroy/reset protected state on account/workspace changes. Review all root providers inventoried in [01](01-current-architecture-inventory.md#frontend-inventory-s), not just visible pages.

Gate: blocked-response account-switch tests, 401/403/deep-link navigation, cross-tab changes/BFCache, no cached private content after logout, no bearer storage in localStorage, five viewport sizes/both themes, keyboard/focus checks and timer continuity while logged out/offline. No automatic mutation replay or timer pause/stop on auth lifecycle events.

## Stage E — Existing-data adoption and scoped backup/recovery

Scope: implement a deterministic operator migration preview/apply mechanism, typed reference and index migration, legacy v1→scoped backup adapter, workspace restore remapping, explicit destination ownership and private export allowlists. Keep operational disaster recovery separate. Account deactivation/deletion planning must not globally cascade through unrelated workspaces; destructive lifecycle operations need their own explicit reviewed acceptance.

Expected impact: `modules/backup/{api,business,persistence}`, validators for Focus/meetings/skills, unified-goal migration compatibility, source identity maps, model/index provisioners and a clearly separated operator entry point. Add new ownership/restore format documentation without removing v1 import support. The read-only audit does not authorize authoring/running the real migration now.

Gate before real adoption: specifically designated verified account/workspace, complete protected backup and isolated recovery proof, conflict-free current inventory, exact reviewed plan and **explicit user migration approval**. Follow [05](05-data-migration-and-recovery-plan.md) including maintenance/index order, source identity/history preservation, active timer anchors and rollback. Then verify real scoped graphs, unchanged unrelated data, no XP/events/unlocks added, idempotence and continued read-only navigation. Same-backup restore in A/B must preserve semantic relationships independently without touching auth data or foreign research.

## Stage F — Consolidated security/regression and deployment handoff

Scope: close the findings register with evidence; run the planned two-account authorization/CSRF/OIDC/restore/concurrency suites and existing research regression; validate docs, builds and quality. Fix packaging exclusion of private artifacts before any image build intended for publication. Prepare production build/start, environment/header/proxy/cookie contracts and operational recovery runbooks for Feature 3.12; do not provision cloud services as a side effect of Feature 3.10.

Expected impact: tests and documentation in both repositories, reviewed production packaging/configuration work only within an authorized implementation stage, no broad unrelated refactor. Synthetic performance tests measure hash queue memory, database pool/transaction cost, timer polling and maximum restore sizes. No load tests use real research. Provider-hosted cookies/CORS/redirect, Atlas and email experiments remain explicit Feature 3.12 gates.

Gate: no unresolved Critical/High public-exposure hazard; migration acceptance and recovery; all research boundaries enforced; manual browser acceptance and explicit publication approval; selected provider/domain/region/retention choices made before public operation. Report any manual screen-reader or cloud experiment not executed. No Git push is authorized by this audit.

## Dependencies and deferred work

B's identity foundations → C's scoped persistence/provisioning → D's protected UI → E's approved real adoption/backup recovery → F's release gates. Pure API auth UI work may be developed in isolation once its B/C contracts exist, but partially implemented scopes must never receive public legacy data. Real adoption cannot precede verified scoped readers, validators, indexes and backup semantics.

Deferred: shared workspace operations, invitations, switching UI, ownership transfer, assignment, customizable RBAC, shared-note permissions, collaborative rewards/proficiency, managed identity provider, Redis, extension grants, Resource Manager, Feature 3.11 landing page, Feature 3.12 provisioning/deployment and Feature 4. Architecture extension points do not enable these capabilities in v1.
