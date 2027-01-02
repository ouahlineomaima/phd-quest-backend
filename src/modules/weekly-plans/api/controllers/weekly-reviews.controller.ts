import { Body, Controller, Get, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../../../auth/api/guards/auth.guard';
import { AuthPolicy } from '../../../auth/api/decorators/auth-policy';
import { WorkspaceGuard } from '../../../workspaces/api/guards/workspace.guard';
import { WorkspacePermissionsGuard } from '../../../workspaces/api/guards/workspace-permissions.guard';
import {
  CurrentWorkspace,
  RequirePermissions,
} from '../../../workspaces/api/decorators/workspace.decorator';
import { WorkspacePermission as Permission } from '../../../workspaces/business/permissions';
import type { ResearchContext } from '../../../../database/research-scope';
import { WeeklyReviewsService } from '../../business/services/weekly-reviews.service';
import { WeeklyReviewCommandDto } from '../dtos/weekly-review.dto';

@UseGuards(AuthGuard, WorkspaceGuard, WorkspacePermissionsGuard)
@Controller('weekly-plans/:id/review')
export class WeeklyReviewsController {
  constructor(private readonly reviews: WeeklyReviewsService) {}
  @Get()
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  @RequirePermissions(Permission.PLAN_READ, Permission.GOAL_READ, Permission.PROGRESS_READ)
  read(@Param('id') id: string, @CurrentWorkspace() context: ResearchContext) {
    return this.reviews.read(id, context);
  }
  @Post()
  @HttpCode(200)
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(
    Permission.PLAN_READ,
    Permission.PLAN_UPDATE,
    Permission.GOAL_READ,
    Permission.PROGRESS_READ,
  )
  change(
    @Param('id') id: string,
    @Body() input: WeeklyReviewCommandDto,
    @CurrentWorkspace() context: ResearchContext,
  ) {
    return this.reviews.change(id, input, context);
  }
}
