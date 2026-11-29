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
import { Body, Controller, Get, Param, Patch } from '@nestjs/common';
import { TaskProgressService } from '../../business/services/task-progress.service';
import { CompleteTaskDto, EmptyReopenBodyPipe } from '../dtos/task-progress.dto';
@UseGuards(AuthGuard, WorkspaceGuard, WorkspacePermissionsGuard)
@Controller('weekly-plans')
export class TaskProgressController {
  constructor(private readonly progress: TaskProgressService) {}
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  @RequirePermissions(WorkspacePermission.PROGRESS_READ)
  @Get(':planId/progress')
  read(
    @Param('planId') id: string,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.progress.read(id, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.TASK_COMPLETE)
  @Patch(':planId/tasks/:taskId/complete')
  complete(
    @Param('planId') id: string,
    @Param('taskId') task: string,
    @Body() input: CompleteTaskDto,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.progress.change(id, task, 'complete', input.actualMinutes, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.TASK_REOPEN)
  @Patch(':planId/tasks/:taskId/reopen')
  reopen(
    @Param('planId') id: string,
    @Param('taskId') task: string,
    @Body(new EmptyReopenBodyPipe()) _input: unknown,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.progress.change(id, task, 'reopen', undefined, research);
  }
}
