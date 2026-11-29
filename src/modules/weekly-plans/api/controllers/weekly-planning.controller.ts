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
import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { WeeklyPlanningService } from '../../business/services/weekly-planning.service';
import { ConfirmPlanningDto, PlanningCommandDto } from '../dtos/planning.dto';
@UseGuards(AuthGuard, WorkspaceGuard, WorkspacePermissionsGuard)
@Controller('weekly-plans/planning')
export class WeeklyPlanningController {
  constructor(private readonly planning: WeeklyPlanningService) {}
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  @RequirePermissions(WorkspacePermission.PLAN_READ, WorkspacePermission.GOAL_READ)
  @Get('context')
  context(
    @Query('date') date: string,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.planning.context(date, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.PLAN_READ, WorkspacePermission.GOAL_READ)
  @Post('preview')
  @HttpCode(200)
  preview(
    @Body() command: PlanningCommandDto,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.planning.preview(command, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.PLAN_UPDATE)
  @Post('confirm')
  confirm(
    @Body() input: ConfirmPlanningDto,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.planning.confirm(input, research);
  }
}
