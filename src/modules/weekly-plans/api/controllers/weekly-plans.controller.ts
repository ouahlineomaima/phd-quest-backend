import { Post } from '@nestjs/common';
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
import { Body, Controller, Get, HttpCode, Param, Patch } from '@nestjs/common';
import { WeeklyPlansService } from '../../business/services/weekly-plans.service';
import { ImportPlanDto } from '../dtos/import-plan.dto';
import { TaskDescriptionDto } from '../dtos/task-description.dto';

@UseGuards(AuthGuard, WorkspaceGuard, WorkspacePermissionsGuard)
@Controller('weekly-plans')
export class WeeklyPlansController {
  constructor(private readonly plans: WeeklyPlansService) {}

  @AuthPolicy({ session: 'required', csrf: 'session', action: 'heavy_read' })
  @RequirePermissions(WorkspacePermission.PLAN_IMPORT)
  @Post('import/preview')
  @HttpCode(200)
  preview(
    @Body() input: ImportPlanDto,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.plans.preview(input, research);
  }

  @AuthPolicy({ session: 'required', csrf: 'session', action: 'heavy_write' })
  @RequirePermissions(WorkspacePermission.PLAN_IMPORT)
  @Post('import/confirm')
  confirm(
    @Body() input: ImportPlanDto,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.plans.confirm(input, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  @RequirePermissions(WorkspacePermission.PLAN_READ)
  @Get()
  list(@CurrentWorkspace() research: ResearchContext = missingResearchScope()) {
    return this.plans.list(research);
  }
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  @RequirePermissions(WorkspacePermission.PLAN_READ)
  @Get(':id')
  detail(
    @Param('id') id: string,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.plans.detail(id, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.TASK_UPDATE)
  @Patch(':id/tasks/:taskId/description')
  updateDescription(
    @Param('id') id: string,
    @Param('taskId') taskId: string,
    @Body() input: TaskDescriptionDto,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.plans.updateDescription(id, taskId, input.description, research);
  }
}
