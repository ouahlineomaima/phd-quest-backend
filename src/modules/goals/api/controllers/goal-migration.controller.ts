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
import { Body, Controller, Get, Post } from '@nestjs/common';
import { GoalMigrationService } from '../../business/services/goal-migration.service';
import { ConfirmGoalMigrationDto } from '../dtos/goal-migration.dto';
@UseGuards(AuthGuard, WorkspaceGuard, WorkspacePermissionsGuard)
@Controller('goals/migration')
export class GoalMigrationController {
  constructor(private readonly migration: GoalMigrationService) {}
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  @RequirePermissions(WorkspacePermission.GOAL_MIGRATE)
  @Get('preview')
  preview(@CurrentWorkspace() research: ResearchContext = missingResearchScope()) {
    return this.migration.preview(research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.GOAL_MIGRATE)
  @Post('confirm')
  confirm(
    @Body() body: ConfirmGoalMigrationDto,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.migration.confirm(body, research);
  }
}
