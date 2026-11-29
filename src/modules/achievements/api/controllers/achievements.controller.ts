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
import { EmptyReopenBodyPipe } from '../../../weekly-plans/api/dtos/task-progress.dto';
import { Body, Controller, Get, Post, HttpCode } from '@nestjs/common';
import { AchievementsService } from '../../business/services/achievements.service';
@UseGuards(AuthGuard, WorkspaceGuard, WorkspacePermissionsGuard)
@Controller('achievements')
export class AchievementsController {
  constructor(private readonly achievements: AchievementsService) {}
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  @RequirePermissions(WorkspacePermission.ACHIEVEMENT_READ)
  @Get()
  list(@CurrentWorkspace() research: ResearchContext = missingResearchScope()) {
    return this.achievements.read(research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.ACHIEVEMENT_EVALUATE)
  @Post('evaluate')
  @HttpCode(200)
  evaluate(
    @Body(new EmptyReopenBodyPipe()) _body: unknown,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.achievements.refresh(research);
  }
}
