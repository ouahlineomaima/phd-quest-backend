import { Injectable, UnauthorizedException } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { IDENTITY } from '../../../auth/api/decorators/auth-policy';
import { WORKSPACE_CONTEXT } from '../contracts/workspace-context';
import type { WorkspaceRequest } from '../contracts/workspace-context';
import { WorkspacesService } from '../../business/services/workspaces.service';
@Injectable()
export class WorkspaceGuard implements CanActivate {
  constructor(private readonly workspaces: WorkspacesService) {}
  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<WorkspaceRequest>(),
      identity = request[IDENTITY];
    if (!identity)
      throw new UnauthorizedException({
        code: 'AUTH_REQUIRED',
        message: 'Sign in again to continue.',
      });
    const workspace = await this.workspaces.resolve(identity);
    Object.defineProperty(request, WORKSPACE_CONTEXT, {
      value: workspace,
      writable: false,
      enumerable: false,
    });
    return true;
  }
}
