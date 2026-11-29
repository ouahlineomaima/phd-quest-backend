# Stage C — workspace foundation

Stage C adds personal workspace persistence, atomic provisioning and reusable authorization inside the approved `phd-quest-auth-stage-b` worktree / `feat/auth-stage-b` branch. The Stage C brief supersedes earlier Stage A proposals for workspace reservation before verification, `personalOwnerId`, research seeding and research scoping in this stage. No research module is imported, changed or initialized.

## Module and persistence

One `src/modules/workspaces/workspaces.module.ts` contains its controller, DTO/context/decorators/guards, permission policy, provisioning/resolution service and persistence repository/models/enums/interfaces. It imports UsersModule, not authentication lifecycle services, avoiding provider cycles. The existing isolated auth composition imports WorkspacesModule and exports its existing auth guard/dependencies for dependency injection across that feature boundary. This uses Nest module visibility, **not** an APP_GUARD/global route guard. The legacy research application does not import either composition.

Exactly two domain collections are added to the existing isolated database allowlist:

| Collection              | Fields                                        | Indexes beyond `_id`                                   |
| ----------------------- | --------------------------------------------- | ------------------------------------------------------ |
| `workspaces`            | name, type, createdBy, timestamps             | Partial unique `{createdBy:1}` where type=`PERSONAL`   |
| `workspace_memberships` | workspaceId, userId, role, status, timestamps | Unique `{workspaceId:1,userId:1}`; lookup `{userId:1}` |

Workspace type/creator and membership reference fields are immutable. Schemas use strict unknown-field rejection, required references/closed enums, timestamps and disabled automatic DDL. The existing auth repository verifies the exact permitted DB name, collection allowlist and development/test ownership marker **before** calling workspace index initialization. Existing auth indexes are unchanged. No roles/permissions/settings/invitation collections or dependencies are added.

Only PERSONAL, ACTIVE, OWNER is operational. SHARED / ADMIN / MEMBER / VIEWER / INACTIVE are reserved persisted definitions and grant no access. Names are `<persisted displayName> Workspace`, at most 110 UTF-16 code units: the existing user persistence limit is 100, plus the ten-unit suffix. Unicode is preserved without truncation. Names are not unique, identity selectors or authorization evidence. Subsequent authentication never renames a workspace.

## Provisioning lifecycle

`WorkspacesService.ensurePersonal(userId, session)` requires an already active caller transaction, reloads the user, checks active/verified status and uses the existing per-user authentication fence. It does not open a nested transaction. Unique indexes plus Mongo transaction conflict retry serialize concurrent attempts.

- Pending password registration still creates no workspace.
- Email verification consumes the action, verifies/activates the user, creates the personal workspace and ACTIVE OWNER membership in the same transaction. Membership insertion failure rolls everything back, including token consumption.
- `SessionService.issue` ensures the workspace before normal session insertion, in its existing transaction. This covers new eligible Google account/identity creation and successful login of old verified synthetic accounts. Google accounts needing local verification wait until activation.
- Existing valid workspace/membership is reused unchanged. If none exists and no conflicting membership is present, it is provisioned. An existing workspace with a missing, inactive, reserved, foreign or conflicting membership is denied; no silent repair, reactivation or elevation occurs. Unrelated/dangling membership without a personal workspace is likewise denied as inconsistent.
- Password reset and explicit identity linking do not call provisioning; they preserve workspace identity and membership status. Existing Stage B sessions without workspaces receive 403 from the workspace read until successful reauthentication/login provisions the missing records.

Resolution conservatively requires exactly one related membership: the authenticated user's personal OWNER pair. Additional memberships for either that user or that personal workspace are treated as conflicting in this personal-only stage. This is intentional fail-closed behavior, not collaboration support.

No startup bulk migration, GET provisioning, research revision use, external calls/email inside transactions, research starter data, timers, XP or backup changes are introduced. The existing auth dev DB is retained; startup only creates the two empty collections/indexes and does not provision existing accounts. The original frontend/backend/Mongo services stay running unchanged; only the existing isolated auth service is rebuilt/recreated.

See [authorization and Stage D contract](01-authorization-contract.md) and [verification/acceptance report](02-verification-report.md).
