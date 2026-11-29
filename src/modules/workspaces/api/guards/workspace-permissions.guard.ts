import { ForbiddenException, Injectable } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { WORKSPACE_CONTEXT } from '../contracts/workspace-context';
import type { WorkspaceRequest } from '../contracts/workspace-context';
import { REQUIRED_PERMISSIONS } from '../decorators/workspace.decorator';
import { knownPermission, permissionsFor } from '../../business/permissions';
@Injectable()
export class WorkspacePermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}
  canActivate(context: ExecutionContext) {
    const workspace = context.switchToHttp().getRequest<WorkspaceRequest>()[WORKSPACE_CONTEXT],
      required = this.reflector.get<unknown>(REQUIRED_PERMISSIONS, context.getHandler());
    if (
      !workspace ||
      !Array.isArray(required) ||
      !required.length ||
      new Set(required).size !== required.length ||
      !required.every(knownPermission)
    )
      throw new ForbiddenException({
        code: 'WORKSPACE_PERMISSION_DENIED',
        message: 'The required workspace permission is unavailable.',
      });
    const allowed = permissionsFor(workspace.workspace.type, workspace.role);
    if (
      !workspace.permissions.every((p) => knownPermission(p) && allowed.includes(p)) ||
      !required.every((p) => workspace.permissions.includes(p) && allowed.includes(p))
    )
      throw new ForbiddenException({
        code: 'WORKSPACE_PERMISSION_DENIED',
        message: 'The required workspace permission is unavailable.',
      });
    return true;
  }
}
