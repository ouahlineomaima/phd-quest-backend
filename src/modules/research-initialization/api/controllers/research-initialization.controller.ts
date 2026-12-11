import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../../../auth/api/guards/auth.guard';
import { AuthPolicy } from '../../../auth/api/decorators/auth-policy';
import { WorkspaceGuard } from '../../../workspaces/api/guards/workspace.guard';
import { WorkspacePermissionsGuard } from '../../../workspaces/api/guards/workspace-permissions.guard';
import {
  CurrentWorkspace,
  RequirePermissions,
} from '../../../workspaces/api/decorators/workspace.decorator';
import { WorkspacePermission } from '../../../workspaces/business/permissions';
import { missingResearchScope } from '../../../../database/research-scope';
import type { ResearchContext } from '../../../../database/research-scope';
import { EmptyReopenBodyPipe } from '../../../weekly-plans/api/dtos/task-progress.dto';
import {
  INITIALIZATION_PERMISSIONS,
  ResearchInitializationService,
} from '../../business/services/research-initialization.service';

@UseGuards(AuthGuard, WorkspaceGuard, WorkspacePermissionsGuard)
@Controller('research/initialization')
export class ResearchInitializationController {
  constructor(private readonly service: ResearchInitializationService) {}
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'identity' })
  @RequirePermissions(WorkspacePermission.WORKSPACE_READ)
  @Get()
  status(@CurrentWorkspace() context: ResearchContext = missingResearchScope()) {
    return this.service.status(context);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(...INITIALIZATION_PERMISSIONS)
  @Post()
  initialize(
    @Body(new EmptyReopenBodyPipe()) _body: unknown,
    @CurrentWorkspace() context: ResearchContext = missingResearchScope(),
  ) {
    return this.service.initialize(context);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(...INITIALIZATION_PERMISSIONS)
  @Post('empty')
  chooseEmpty(
    @Body(new EmptyReopenBodyPipe()) _body: unknown,
    @CurrentWorkspace() context: ResearchContext = missingResearchScope(),
  ) {
    return this.service.chooseEmpty(context);
  }
}
