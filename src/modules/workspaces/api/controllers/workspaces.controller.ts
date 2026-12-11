import { Controller, Get, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../../../auth/api/guards/auth.guard';
import { AuthPolicy } from '../../../auth/api/decorators/auth-policy';
import { WorkspaceGuard } from '../guards/workspace.guard';
import { WorkspacePermissionsGuard } from '../guards/workspace-permissions.guard';
import { RequirePermissions, CurrentWorkspace } from '../decorators/workspace.decorator';
import { WorkspacePermission } from '../../business/permissions';
import type { WorkspaceContext } from '../contracts/workspace-context';
import type { CurrentWorkspaceDto } from '../dtos/current-workspace.dto';
@Controller('workspaces')
@UseGuards(AuthGuard, WorkspaceGuard, WorkspacePermissionsGuard)
export class WorkspacesController {
  @Get('current')
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'identity' })
  @RequirePermissions(WorkspacePermission.WORKSPACE_READ)
  current(@CurrentWorkspace() workspace: WorkspaceContext): CurrentWorkspaceDto {
    return workspace.workspace;
  }
}
