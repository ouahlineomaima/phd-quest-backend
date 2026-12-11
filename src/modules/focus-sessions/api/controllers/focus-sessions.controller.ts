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
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { FocusLifecycleService } from '../../business/services/focus-lifecycle.service';
import {
  StartFocusDto,
  FocusCommandDto,
  FocusHeartbeatDto,
  StartBreakDto,
} from '../dtos/focus-lifecycle.dto';
import { FocusSessionsService } from '../../business/services/focus-sessions.service';
import {
  ApplyFocusTimeDto,
  FocusHistoryQuery,
  SaveFocusSessionDto,
  TaskTimesQuery,
  CorrectFocusTimeDto,
} from '../dtos/focus-session.dto';
@UseGuards(AuthGuard, WorkspaceGuard, WorkspacePermissionsGuard)
@Controller('focus-sessions')
export class FocusSessionsController {
  constructor(
    private readonly service: FocusSessionsService,
    private readonly lifecycle: FocusLifecycleService,
  ) {}
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  @RequirePermissions(WorkspacePermission.FOCUS_READ)
  @Get('current')
  async current(
    @Res() response: Response,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    response.json(await this.lifecycle.current(research));
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.FOCUS_MANAGE)
  @Post('start')
  start(
    @Body() body: StartFocusDto,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.lifecycle.start(body, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.FOCUS_MANAGE)
  @Post(':id/heartbeat')
  heartbeat(
    @Param('id') id: string,
    @Body() body: FocusHeartbeatDto,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.lifecycle.heartbeat(id, body, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.FOCUS_MANAGE)
  @Post(':id/breaks')
  startBreak(
    @Param('id') id: string,
    @Body() body: StartBreakDto,
    @Headers('if-match') version: string | undefined,
    @CurrentWorkspace() research: ResearchContext,
  ) {
    return this.lifecycle.startBreak(id, body.breakId, body.targetSeconds, version, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.FOCUS_MANAGE)
  @Post(':id/breaks/:breakId/pause')
  pauseBreak(
    @Param('id') id: string,
    @Param('breakId') breakId: string,
    @Body() _body: FocusCommandDto,
    @Headers('if-match') version: string | undefined,
    @CurrentWorkspace() research: ResearchContext,
  ) {
    return this.lifecycle.breakCommand(id, breakId, 'pause', version, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.FOCUS_MANAGE)
  @Post(':id/breaks/:breakId/resume')
  resumeBreak(
    @Param('id') id: string,
    @Param('breakId') breakId: string,
    @Body() _body: FocusCommandDto,
    @Headers('if-match') version: string | undefined,
    @CurrentWorkspace() research: ResearchContext,
  ) {
    return this.lifecycle.breakCommand(id, breakId, 'resume', version, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.FOCUS_MANAGE)
  @Post(':id/breaks/:breakId/end')
  endBreak(
    @Param('id') id: string,
    @Param('breakId') breakId: string,
    @Body() _body: FocusCommandDto,
    @Headers('if-match') version: string | undefined,
    @CurrentWorkspace() research: ResearchContext,
  ) {
    return this.lifecycle.breakCommand(id, breakId, 'end', version, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.FOCUS_MANAGE)
  @Post(':id/breaks/:breakId/notice')
  breakNotice(
    @Param('id') id: string,
    @Param('breakId') breakId: string,
    @Body() _body: FocusCommandDto,
    @Headers('if-match') version: string | undefined,
    @CurrentWorkspace() research: ResearchContext,
  ) {
    return this.lifecycle.claimBreakNotice(id, breakId, version, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.FOCUS_MANAGE)
  @Post(':id/breaks/:breakId/reconcile')
  reconcileBreak(
    @Param('id') id: string,
    @Param('breakId') breakId: string,
    @Body() _body: FocusCommandDto,
    @Headers('if-match') version: string | undefined,
    @CurrentWorkspace() research: ResearchContext,
  ) {
    return this.lifecycle.breakCommand(id, breakId, 'reconcile', version, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.FOCUS_MANAGE)
  @Post(':id/pause')
  pause(
    @Param('id') id: string,
    @Body() body: FocusCommandDto,
    @Headers('if-match') version?: string,
    @Headers('origin') origin?: string,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    // Cached pre-hotfix clients sent an empty keepalive body on pagehide. Reject it
    // without affecting explicit controls (which include a tab ID) or originless CLI commands.
    if (origin && !body.ownerId)
      throw new BadRequestException('Use the explicit Pause timer control.');
    return this.lifecycle.command(id, 'pause', version, undefined, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.FOCUS_MANAGE)
  @Post(':id/resume')
  resume(
    @Param('id') id: string,
    @Body() body: FocusCommandDto,
    @Headers('if-match') version?: string,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.lifecycle.command(id, 'resume', version, body.ownerId, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.FOCUS_MANAGE)
  @Post(':id/claim')
  claim(
    @Param('id') id: string,
    @Body() body: FocusCommandDto,
    @Headers('if-match') version?: string,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.lifecycle.command(id, 'claim', version, body.ownerId, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.FOCUS_MANAGE)
  @Post(':id/reconcile')
  reconcile(
    @Param('id') id: string,
    @Body() _body: FocusCommandDto,
    @Headers('if-match') version?: string,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.lifecycle.command(id, 'reconcile', version, undefined, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.FOCUS_MANAGE)
  @Post(':id/discard')
  discard(
    @Param('id') id: string,
    @Body() _body: FocusCommandDto,
    @Headers('if-match') version?: string,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.lifecycle.command(id, 'discard', version, undefined, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.FOCUS_MANAGE)
  @Post(':id/stop')
  stop(
    @Param('id') id: string,
    @Body() _body: FocusCommandDto,
    @Headers('if-match') version?: string,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.lifecycle.command(id, 'stop', version, undefined, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.FOCUS_MANAGE)
  @Post(':id/correction')
  correct(
    @Param('id') id: string,
    @Body() body: CorrectFocusTimeDto,
    @Headers('if-match') version?: string,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.service.correct(id, body.effectiveMinutes, version, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.FOCUS_MANAGE)
  @Post()
  save(
    @Body() body: SaveFocusSessionDto,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.service.save(body, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  @RequirePermissions(WorkspacePermission.FOCUS_READ)
  @Get()
  history(
    @Query() query: FocusHistoryQuery,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.service.history(query.page, query.limit, research, query);
  }
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  @RequirePermissions(WorkspacePermission.FOCUS_READ)
  @Get('summary')
  summary(@CurrentWorkspace() research: ResearchContext = missingResearchScope()) {
    return this.service.summary(research);
  }
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  @RequirePermissions(WorkspacePermission.FOCUS_READ)
  @Get('task-times')
  taskTimes(
    @Query() query: TaskTimesQuery,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.service.taskTimes(query.weekId, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  @RequirePermissions(WorkspacePermission.FOCUS_READ)
  @Get(':id/application-preview')
  preview(
    @Param('id') id: string,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.service.preview(id, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.FOCUS_APPLY)
  @Post(':id/apply-time')
  apply(
    @Param('id') id: string,
    @Body() body: ApplyFocusTimeDto,
    @Headers('if-match') version?: string,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.service.apply(
      id,
      body.effectiveMinutes,
      version,
      body.expectedActualMinutes,
      research,
    );
  }
}
