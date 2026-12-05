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
import type { ResearchContext } from '../../../../database/research-scope';
import {
  RoadmapManagementService,
  ROADMAP_MIGRATION_PERMISSIONS,
} from '../../business/services/roadmap-management.service';
import {
  RoadmapCommandDto,
  ConfirmRoadmapCommandDto,
  RoadmapMigrationDto,
} from '../dtos/roadmap-management.dto';
@Controller('roadmap')
@UseGuards(AuthGuard, WorkspaceGuard, WorkspacePermissionsGuard)
export class RoadmapManagementController {
  constructor(private readonly roadmap: RoadmapManagementService) {}
  @Get('structure')
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  @RequirePermissions(WorkspacePermission.ROADMAP_READ)
  structure(@CurrentWorkspace() context: ResearchContext) {
    return this.roadmap.structure(context);
  }
  @Post('commands')
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.ROADMAP_READ)
  command(@Body() input: RoadmapCommandDto, @CurrentWorkspace() context: ResearchContext) {
    return this.roadmap.execute(input, context);
  }
  @Post('commands/preview')
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.ROADMAP_UPDATE)
  preview(@Body() input: RoadmapCommandDto, @CurrentWorkspace() context: ResearchContext) {
    return this.roadmap.preview(input, context);
  }
  @Post('commands/confirm')
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.ROADMAP_UPDATE)
  confirm(@Body() input: ConfirmRoadmapCommandDto, @CurrentWorkspace() context: ResearchContext) {
    return this.roadmap.execute(input, context, input);
  }
  @Post('migration/preview')
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(...ROADMAP_MIGRATION_PERMISSIONS)
  migrationPreview(@CurrentWorkspace() context: ResearchContext) {
    return this.roadmap.migrationPreview(context);
  }
  @Post('migration/confirm')
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(...ROADMAP_MIGRATION_PERMISSIONS)
  migrate(@Body() input: RoadmapMigrationDto, @CurrentWorkspace() context: ResearchContext) {
    return this.roadmap.migrate(input, context);
  }
}
