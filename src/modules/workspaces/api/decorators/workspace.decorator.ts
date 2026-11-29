import { createParamDecorator, SetMetadata } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import type { WorkspacePermission } from '../../business/permissions';
import { WORKSPACE_CONTEXT } from '../contracts/workspace-context';
import type { WorkspaceRequest } from '../contracts/workspace-context';
export const REQUIRED_PERMISSIONS = 'phdq.workspace.permissions';
export const RequirePermissions = (...permissions: WorkspacePermission[]) =>
  SetMetadata(REQUIRED_PERMISSIONS, Object.freeze(permissions));
export const CurrentWorkspace = createParamDecorator(
  (_data: unknown, context: ExecutionContext) =>
    context.switchToHttp().getRequest<WorkspaceRequest>()[WORKSPACE_CONTEXT],
);
