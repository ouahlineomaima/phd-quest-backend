# Workspace authorization contract

## Current API and context

The only new functional route is `GET /api/workspaces/current`, on the existing isolated auth API (`http://localhost:3100`). Guard order is explicit:

1. Existing Stage B AuthGuard: opaque session, active verified user, credential epoch and bounded session activity/rate checks.
2. WorkspaceGuard: freshly persisted personal workspace and active OWNER membership resolved from the trusted authenticated user.
3. WorkspacePermissionsGuard: every explicitly required permission must be recognized and granted.
4. WorkspacesController: returns only `{id,name,type,role}`.

The method requires `WORKSPACE_READ`. Missing/invalid session or ineligible account gives 401. Missing/inactive/foreign/conflicting membership, absent personal workspace and reserved roles/types give safe 403 without another user's information. Missing, empty, duplicate, malformed or unknown permission metadata denies access. Persistence failures use the existing sanitized server-error envelope. Existing `/api/auth/me` and login response contracts are unchanged.

No workspace selector is accepted. Client headers, query/body user/workspace IDs, role names or permission lists cannot override the server context; unrelated selector-shaped inputs are ignored. There are no workspace create/edit/delete/list/switch/member/invitation endpoints. The current GET never creates or updates workspace/membership records. Existing Stage B session-touch and abuse-counter behavior remains in AuthGuard.

`WorkspaceContext` is published on a non-enumerable, non-writable symbol and retrieved through `@CurrentWorkspace()`. It contains readonly `userId`, `workspaceId`, `role`, frozen `permissions` and a frozen safe workspace DTO. It comes only from persisted records through `WorkspacesService.resolve(authenticatedIdentity, optionalSession)`. Context is newly resolved per request; no authorization cache or permissions stored in authentication sessions. The creator field alone grants nothing: the matching membership must also be valid.

## Static catalog and explicit grants

`business/permissions.ts` declares 38 domain-operation identifiers. PERSONAL OWNER receives a separately enumerated immutable allowlist; no wildcard or automatic `Object.values` grant. Adding a catalog member requires an explicit grant-policy update. All other roles/types grant an empty list. `@RequirePermissions(...permissions)` has AND semantics.

Mapping to the approved Stage A API inventory (policy definitions only; research routes are untouched):

| Known API family / Stage A permission                                        | Stage C catalog                                                                                                           |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| New current workspace read                                                   | `WORKSPACE_READ`                                                                                                          |
| `planning.read`, plan detail/context/progress reads                          | `PLAN_READ` (plus `PROGRESS_READ` for combined data)                                                                      |
| `planning.write`, manual weekly planning/task management                     | `PLAN_CREATE`, `PLAN_UPDATE`, `TASK_CREATE`, `TASK_UPDATE`, `TASK_DELETE`                                                 |
| Weekly-plan import preview/confirmation                                      | `PLAN_IMPORT`                                                                                                             |
| `task.complete`, completion/reopening                                        | `TASK_COMPLETE`, `TASK_REOPEN`                                                                                            |
| `goals.read`, `goals.write`, manual validation/scopes/promotion/migration    | `GOAL_READ`, `GOAL_CREATE`, `GOAL_UPDATE`, `GOAL_VALIDATE`, `GOAL_REOPEN`, `GOAL_ARCHIVE`, `GOAL_PROMOTE`, `GOAL_MIGRATE` |
| `roadmap.read/write/import`, level/year/link edits and checkpoint validation | `ROADMAP_READ`, `ROADMAP_UPDATE`, `ROADMAP_IMPORT`, `CHECKPOINT_VALIDATE`                                                 |
| `skills.read/write/initialize`, category/prerequisite/evidence edits         | `SKILL_READ`, `SKILL_UPDATE`, `SKILL_INITIALIZE`                                                                          |
| `meetings.read/write`                                                        | `MEETING_READ`, `MEETING_MANAGE`                                                                                          |
| `supervisors.read/write`                                                     | `SUPERVISOR_READ`, `SUPERVISOR_MANAGE`                                                                                    |
| `focus.read/write/apply`                                                     | `FOCUS_READ`, `FOCUS_MANAGE`, `FOCUS_APPLY`                                                                               |
| `progress.read`, dashboard/gamification summaries                            | `PROGRESS_READ`, `DASHBOARD_READ`                                                                                         |
| `achievements.read/evaluate`                                                 | `ACHIEVEMENT_READ`, `ACHIEVEMENT_EVALUATE`                                                                                |
| `workspace.export/restore`                                                   | `BACKUP_EXPORT`, `BACKUP_RESTORE`                                                                                         |

Account/session operations remain authenticated user operations outside the workspace research catalog. Public minimal health remains public; future operator-only routes must not become OWNER capabilities. The GOAL_MIGRATE definition describes an already inventoried API; Stage C executes no research migration. No collaboration permissions or editable policy store exist.

## Stage D integration boundary

Stage D requires separate approval. It must deliberately attach authentication → workspace → required-permission guards to each appropriate research endpoint, then pass trusted context explicitly into domain services/repositories. Authorization guards alone do not scope database queries. All resource lookups, joins, reference graphs, natural keys, upserts, imports, backup paths and operational revisions need verified workspace predicates and inaccessible-resource semantics.

For writes, revalidate the session/user with existing `SessionService.validateInside` and resolve membership inside the caller transaction; add the required membership/revocation concurrency coordination as part of Stage D's scoped write design. Current read authorization is request-time evidence, not a permanent capability. Do not reuse an old context or cache permissions across requests. This stage adds no membership editing APIs or membership authorization-version/fence fields.

Keep existing history/XP/streak/timer/backup semantics and the user-approved one-active-timer-per-user future invariant. Do not infer ownership of the real research database from first registration or workspace creator. Real ownership assignment/migration needs its later explicit approval. Production still refuses startup; research authorization, query/index/revision scoping, timer ownership, backup isolation, frontend integration and migration remain unimplemented later gates. Live Google/Resend validation remains pending and is not required for the mock-tested Stage C foundation.
