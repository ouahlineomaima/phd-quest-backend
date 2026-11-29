import type { AuthRequest } from '../../../auth/api/decorators/auth-policy';
import type { AuthenticatedIdentity } from '../../../auth/api/contracts/auth-context';
import type { WorkspaceRole } from '../../persistence/enums/workspace.enums';
import type { WorkspacePermission } from '../../business/permissions';
import type { CurrentWorkspaceDto } from '../dtos/current-workspace.dto';
export const WORKSPACE_CONTEXT: unique symbol = Symbol('trusted workspace');
export interface WorkspaceContext {
  readonly identity: AuthenticatedIdentity;
  readonly userId: string;
  readonly workspaceId: string;
  readonly role: WorkspaceRole;
  readonly permissions: readonly WorkspacePermission[];
  readonly workspace: Readonly<CurrentWorkspaceDto>;
}
export interface WorkspaceRequest extends AuthRequest {
  readonly [WORKSPACE_CONTEXT]?: WorkspaceContext;
}
