# Feature 3.10 Stage A: architecture and ownership audit

Audit completed: 2026-11-29 (initial inspection began under the 2026-11-28 client date). Backend baseline `de31233`; frontend baseline `f6c800c`. Both repositories started clean on `main`, 0 ahead / 0 behind their locally known `origin/main`; no remote fetch was performed. Paths are relative to this directory unless specified otherwise.

## Outcome and readiness

**READY for a separately approved Stage B implementation in isolation. Not ready for public multi-user operation.** The persistence and route inventories are complete, ownership boundaries are coherent, and migration hazards have explicit designs. This audit does not authorize Stage B, ownership assignment, index changes, migration, or deployment.

The current application is a deliberate local, single-workspace application. Its browser-origin boundary is not authentication: see [browserWriteBoundary, lines 4–39](../../../src/common/browser-write-boundary.ts#L4). No authentication or workspace guard is registered in [configureApi, lines 17–66](../../../src/common/configure-api.ts#L17) or the inventoried controllers. Local Compose binds published services to loopback. Missing multi-user capabilities are release prerequisites, not evidence of an internet exploit against the current installation.

## Verified inventory

- Backend: NestJS **11.2.10**, Mongoose **8.24.9**, Express **5.2.1**, TypeScript **5.9.3** from `package-lock.json`; 12 feature modules plus App, Database and Time modules; 16 controller classes; **80 declared HTTP routes**.
- Frontend: Angular core **22.2.6**, CLI/build **22.2.7**, TypeScript **6.0.3** from its lockfile; 10 feature directories, standalone lazy routes, signals and RxJS. No authentication route guard or HTTP interceptor is configured.
- Runtime observations: both application containers use Node **24.22.3**; MongoDB **8.0.38**, replica set `rs0`; all three containers healthy. Services were not restarted.
- Persistence: **12 registered root Mongoose models**, 26 schema constructors including 14 embedded schemas; **13 live collections**, including raw `_application_control`. Source and runtime collection inventories match; no unexpected live collection was found.
- Collection ownership proposal: GLOBAL **0**, USER **0**, WORKSPACE **9** including operational control, USER_AND_WORKSPACE **4**. All 13 currently lack account ownership. No collection classification is unresolved; the real data's designated future account remains intentionally unassigned.

## Main findings

The [17-item findings register](10-findings-and-open-decisions.md) contains 1 Critical, 9 High, 5 Medium and 2 Low items, with source evidence and implementation gates. These are current source findings and conditional multi-user release hazards, not penetration-test results.

The most consequential hazards are global backup deletion, unscoped reads/writes and relationship resolution, globally unique natural keys, startup initialization of one shared research environment, the global write revision, the application-wide active timer, account-insensitive frontend state, and backend Docker packaging that does not exclude local audit/backup artifacts. Merely adding a login screen or an ownership column would leave these hazards intact.

## Recommended direction

Keep native NestJS email/password and Google OIDC authentication, Argon2id, MongoDB-backed opaque sessions, and the existing module folders. Authenticate at the boundary, resolve membership and permissions server-side, then explicitly propagate trusted scope through services, transactions and repositories. Keep globally unique root IDs, but scope access and logical uniqueness. Separate source-defined templates from workspace instances and personal earned activity.

Only active OWNER membership in an active personal workspace grants research access in the first release. Shared types and ADMIN/MEMBER/VIEWER roles remain denied. Recommend one active timer per authenticated user across workspaces; authentication expiry clears the client view without pausing or stopping the persisted timer.

Adopt existing research records only through a separately approved offline migration into a specifically designated account/workspace. Normal registration must never claim unowned data. Workspace restore must replace only its destination, remap colliding identities and exclude authentication material. Operational disaster recovery remains a separate privileged process.

Cloudflare Pages + a narrowly routed Pages Function forwarding `/api/*`, Render's production Node process, Atlas and Resend remain suitable targets for validation. Provider documentation confirms the building blocks; no cloud compatibility experiment or concurrent-user benchmark was executed. See [deployment assessment](07-deployment-readiness-assessment.md).

## Document map

1. [Current architecture, all routes and query catalog](01-current-architecture-inventory.md)
2. [Ownership, persistence and complete index matrix](02-ownership-and-persistence-matrix.md)
3. [Authentication, authorization, frontend isolation and provisioning](03-authentication-and-authorization-design.md)
4. [Research-domain impact and concurrency](04-research-domain-impact-analysis.md)
5. [Migration, workspace backup and recovery](05-data-migration-and-recovery-plan.md)
6. [Threat model and future verification](06-security-and-verification-plan.md)
7. [Deployment readiness and capacity observations](07-deployment-readiness-assessment.md)
8. [Stages B–F implementation roadmap](08-implementation-roadmap.md)
9. [Ten architecture decision records](09-architecture-decision-records.md)
10. [Findings and genuine open decisions](10-findings-and-open-decisions.md)

## Boundaries and preservation

Only this documentation directory may change. No builds, dependency installation, application tests, research API mutations, migrations, restores, index changes, or service restarts are part of this audit. Database observations use direct driver reads, a snapshot transaction, collection/index metadata and `dbStats`; no application initialization is invoked. Before/after preservation results are recorded in the migration plan. Temporary audit scripts and hash-only snapshots stay outside both repositories; private research content is not included in these documents.
