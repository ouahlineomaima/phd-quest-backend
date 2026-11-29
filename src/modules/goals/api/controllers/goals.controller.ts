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
import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { GoalsService } from '../../business/services/goals.service';
import { CreateGoalDto, EditGoalDto, GoalFilterDto } from '../dtos/goal.dto';
import { EmptyReopenBodyPipe } from '../../../weekly-plans/api/dtos/task-progress.dto';
@UseGuards(AuthGuard, WorkspaceGuard, WorkspacePermissionsGuard)
@Controller('goals')
export class GoalsController {
  constructor(private readonly goals: GoalsService) {}
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  @RequirePermissions(WorkspacePermission.GOAL_READ)
  @Get()
  list(
    @Query() filter: GoalFilterDto,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.goals.list(filter, undefined, undefined, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.GOAL_CREATE)
  @Post()
  create(
    @Body() input: CreateGoalDto,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.goals.create(input, undefined, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.GOAL_UPDATE, WorkspacePermission.GOAL_PROMOTE)
  @Patch(':id')
  edit(
    @Param('id') id: string,
    @Body() input: EditGoalDto,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.goals.edit(id, input, undefined, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.GOAL_VALIDATE)
  @Patch(':id/complete')
  complete(
    @Param('id') id: string,
    @Body(new EmptyReopenBodyPipe()) _input: unknown,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.goals.transition(id, 'complete', undefined, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.GOAL_REOPEN)
  @Patch(':id/reopen')
  reopen(
    @Param('id') id: string,
    @Body(new EmptyReopenBodyPipe()) _input: unknown,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.goals.transition(id, 'reopen', undefined, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.GOAL_ARCHIVE)
  @Patch(':id/archive')
  archive(
    @Param('id') id: string,
    @Body(new EmptyReopenBodyPipe()) _input: unknown,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.goals.transition(id, 'archive', undefined, research);
  }
}
