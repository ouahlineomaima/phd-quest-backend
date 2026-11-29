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
import { Body, Headers, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { MeetingsService } from '../../business/services/meetings.service';
import {
  ActionFieldsDto,
  ActionFilterDto,
  CreateMeetingDto,
  CreateSupervisorDto,
  MeetingFieldsDto,
  MeetingFilterDto,
  MeetingStatusDto,
  SupervisorFieldsDto,
  SupervisorFilterDto,
} from '../dtos/meeting.dto';
import { EmptyReopenBodyPipe } from '../../../weekly-plans/api/dtos/task-progress.dto';
@UseGuards(AuthGuard, WorkspaceGuard, WorkspacePermissionsGuard)
@Controller('supervisors')
export class SupervisorsController {
  constructor(private readonly service: MeetingsService) {}
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  @RequirePermissions(WorkspacePermission.SUPERVISOR_READ)
  @Get()
  list(
    @Query() filter: SupervisorFilterDto,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.service.supervisors(filter.archived, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.SUPERVISOR_MANAGE)
  @Post()
  create(
    @Body() input: CreateSupervisorDto,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.service.createSupervisor(input, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.SUPERVISOR_MANAGE)
  @Patch(':id')
  edit(
    @Param('id') id: string,
    @Body() input: SupervisorFieldsDto,
    @Headers('if-match') version?: string,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.service.editSupervisor(id, input, version, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.SUPERVISOR_MANAGE)
  @Patch(':id/archive')
  archive(
    @Param('id') id: string,
    @Body(new EmptyReopenBodyPipe()) _body: unknown,
    @Headers('if-match') version?: string,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.service.archiveSupervisor(id, version, research);
  }
}
@UseGuards(AuthGuard, WorkspaceGuard, WorkspacePermissionsGuard)
@Controller('supervisor-meetings')
export class MeetingsController {
  constructor(private readonly service: MeetingsService) {}
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  @RequirePermissions(WorkspacePermission.MEETING_READ)
  @Get()
  list(
    @Query() filter: MeetingFilterDto,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.service.list(filter, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  @RequirePermissions(WorkspacePermission.MEETING_READ)
  @Get('actions')
  actions(
    @Query() filter: ActionFilterDto,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.service.actions(filter, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  @RequirePermissions(WorkspacePermission.MEETING_READ)
  @Get('summary')
  summary(@CurrentWorkspace() research: ResearchContext = missingResearchScope()) {
    return this.service.summary(research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.MEETING_MANAGE)
  @Post()
  create(
    @Body() input: CreateMeetingDto,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.service.create(input, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  @RequirePermissions(WorkspacePermission.MEETING_READ)
  @Get(':id')
  detail(
    @Param('id') id: string,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.service.detail(id, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.MEETING_MANAGE)
  @Patch(':id')
  edit(
    @Param('id') id: string,
    @Body() input: MeetingFieldsDto,
    @Headers('if-match') version?: string,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.service.edit(id, input, version, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.MEETING_MANAGE)
  @Patch(':id/status')
  status(
    @Param('id') id: string,
    @Body() input: MeetingStatusDto,
    @Headers('if-match') version?: string,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.service.status(id, input.status, version, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.MEETING_MANAGE)
  @Patch(':id/archive')
  archive(
    @Param('id') id: string,
    @Body(new EmptyReopenBodyPipe()) _body: unknown,
    @Headers('if-match') version?: string,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.service.archive(id, version, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.MEETING_MANAGE)
  @Post(':id/actions')
  createAction(
    @Param('id') id: string,
    @Body() input: ActionFieldsDto,
    @Headers('if-match') version?: string,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.service.action(id, null, input, false, version, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.MEETING_MANAGE)
  @Patch(':id/actions/:actionId')
  editAction(
    @Param('id') id: string,
    @Param('actionId') actionId: string,
    @Body() input: ActionFieldsDto,
    @Headers('if-match') version?: string,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.service.action(id, actionId, input, false, version, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.MEETING_MANAGE)
  @Delete(':id/actions/:actionId')
  removeAction(
    @Param('id') id: string,
    @Param('actionId') actionId: string,
    @Body(new EmptyReopenBodyPipe()) _body: unknown,
    @Headers('if-match') version?: string,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.service.action(id, actionId, {}, true, version, research);
  }
}
