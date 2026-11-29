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
import { Body, Controller, Get, Param, ParseIntPipe, Patch } from '@nestjs/common';
import { RoadmapService } from '../../business/services/roadmap.service';
import {
  CheckpointGoalsDto,
  CheckpointUpdateDto,
  CompleteLevelDto,
  EditLevelDto,
  EditYearTitleDto,
} from '../dtos/roadmap.dto';
@UseGuards(AuthGuard, WorkspaceGuard, WorkspacePermissionsGuard)
@Controller('roadmap')
export class RoadmapController {
  constructor(private readonly roadmap: RoadmapService) {}
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  @RequirePermissions(WorkspacePermission.ROADMAP_READ)
  @Get()
  list(@CurrentWorkspace() research: ResearchContext = missingResearchScope()) {
    return this.roadmap.list(undefined, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.ROADMAP_UPDATE)
  @Patch('years/:yearNumber')
  editYearTitle(
    @Param('yearNumber', ParseIntPipe) year: number,
    @Body() input: EditYearTitleDto,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.roadmap.editYearTitle(year, input.title, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  @RequirePermissions(WorkspacePermission.ROADMAP_READ)
  @Get(':levelNumber')
  detail(
    @Param('levelNumber', ParseIntPipe) number: number,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.roadmap.detail(number, undefined, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.ROADMAP_UPDATE)
  @Patch(':levelNumber')
  edit(
    @Param('levelNumber', ParseIntPipe) number: number,
    @Body() input: EditLevelDto,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.roadmap.edit(number, input.description, input.title, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.CHECKPOINT_VALIDATE)
  @Patch(':levelNumber/checkpoints/:checkpointId')
  checkpoint(
    @Param('levelNumber', ParseIntPipe) number: number,
    @Param('checkpointId') id: string,
    @Body() input: CheckpointUpdateDto,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.roadmap.checkpoint(number, id, input, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.ROADMAP_UPDATE)
  @Patch(':levelNumber/checkpoints/:checkpointId/goals')
  linkGoals(
    @Param('levelNumber', ParseIntPipe) number: number,
    @Param('checkpointId') id: string,
    @Body() input: CheckpointGoalsDto,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.roadmap.linkGoals(number, id, input.goalIds, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.ROADMAP_UPDATE)
  @Post(':levelNumber/complete')
  complete(
    @Param('levelNumber', ParseIntPipe) number: number,
    @Body() _input: CompleteLevelDto,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.roadmap.complete(number, research);
  }
}
