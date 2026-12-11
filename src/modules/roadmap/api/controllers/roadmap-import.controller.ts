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
import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { RoadmapImportService } from '../../business/services/roadmap-import.service';
import { ConfirmRoadmapDto, PreviewRoadmapDto } from '../dtos/roadmap-import.dto';
@UseGuards(AuthGuard, WorkspaceGuard, WorkspacePermissionsGuard)
@Controller('roadmap/import')
export class RoadmapImportController {
  constructor(private readonly importer: RoadmapImportService) {}
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'heavy_read' })
  @RequirePermissions(WorkspacePermission.ROADMAP_IMPORT)
  @Post('preview')
  @HttpCode(200)
  preview(
    @Body() input: PreviewRoadmapDto,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.importer.preview(input.roadmap, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'heavy_write' })
  @RequirePermissions(WorkspacePermission.ROADMAP_IMPORT)
  @Post('confirm')
  confirm(
    @Body() input: ConfirmRoadmapDto,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.importer.confirm(input, research);
  }
}
