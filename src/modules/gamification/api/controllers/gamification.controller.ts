import { UseGuards } from '@nestjs/common';
import { AuthGuard } from '../../../auth/api/guards/auth.guard';
import { AuthPolicy } from '../../../auth/api/decorators/auth-policy';
import { WorkspaceGuard } from '../../../workspaces/api/guards/workspace.guard';
import { WorkspacePermissionsGuard } from '../../../workspaces/api/guards/workspace-permissions.guard';
import {
  RequirePermissions,
  CurrentWorkspace,
} from '../../../workspaces/api/decorators/workspace.decorator';
import { WorkspacePermission } from '../../../workspaces/business/permissions';
import { missingResearchScope } from '../../../../database/research-scope';
import type { ResearchContext } from '../../../../database/research-scope';
import { Controller, Get } from '@nestjs/common';
import { GamificationService } from '../../business/services/gamification.service';
@UseGuards(AuthGuard, WorkspaceGuard, WorkspacePermissionsGuard)
@Controller('gamification')
export class GamificationController {
  constructor(private readonly gamification: GamificationService) {}
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  @RequirePermissions(WorkspacePermission.PROGRESS_READ)
  @Get('summary')
  summary(@CurrentWorkspace() research: ResearchContext = missingResearchScope()) {
    return this.gamification.summary(undefined, undefined, research);
  }
}
