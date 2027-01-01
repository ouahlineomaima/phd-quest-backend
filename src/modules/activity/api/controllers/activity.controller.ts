import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../../../auth/api/guards/auth.guard';
import { AuthPolicy } from '../../../auth/api/decorators/auth-policy';
import { WorkspaceGuard } from '../../../workspaces/api/guards/workspace.guard';
import { WorkspacePermissionsGuard } from '../../../workspaces/api/guards/workspace-permissions.guard';
import {
  CurrentWorkspace,
  RequirePermissions,
} from '../../../workspaces/api/decorators/workspace.decorator';
import type { ResearchContext } from '../../../../database/research-scope';
import {
  ActivityService,
  ACTIVITY_READ_PERMISSIONS,
} from '../../business/services/activity.service';
import {
  ActivityEventsQuery,
  ActivityRangeQuery,
  ActivityYearQuery,
  StreakHistoryQuery,
} from '../dtos/activity.dto';

@UseGuards(AuthGuard, WorkspaceGuard, WorkspacePermissionsGuard)
@Controller('activity')
export class ActivityController {
  constructor(private readonly activity: ActivityService) {}
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  @RequirePermissions(...ACTIVITY_READ_PERMISSIONS)
  @Get('streak-history')
  history(@Query() query: StreakHistoryQuery, @CurrentWorkspace() research: ResearchContext) {
    return this.activity.history(query.page, query.pageSize, research, query.mode);
  }
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  @RequirePermissions(...ACTIVITY_READ_PERMISSIONS)
  @Get('summary')
  summary(@Query() query: ActivityYearQuery, @CurrentWorkspace() research: ResearchContext) {
    return this.activity.summary(query.year, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  @RequirePermissions(...ACTIVITY_READ_PERMISSIONS)
  @Get('daily')
  daily(@Query() query: ActivityRangeQuery, @CurrentWorkspace() research: ResearchContext) {
    return this.activity.daily(query.from, query.to, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  @RequirePermissions(...ACTIVITY_READ_PERMISSIONS)
  @Get('daily/:date/events')
  events(
    @Param('date') date: string,
    @Query() query: ActivityEventsQuery,
    @CurrentWorkspace() research: ResearchContext,
  ) {
    return this.activity.events(date, query, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  @RequirePermissions(...ACTIVITY_READ_PERMISSIONS)
  @Get('daily/:date')
  detail(@Param('date') date: string, @CurrentWorkspace() research: ResearchContext) {
    return this.activity.detail(date, research);
  }
}
