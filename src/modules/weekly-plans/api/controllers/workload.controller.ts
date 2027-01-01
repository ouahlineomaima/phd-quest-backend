import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../../../auth/api/guards/auth.guard';
import { AuthPolicy } from '../../../auth/api/decorators/auth-policy';
import { WorkspaceGuard } from '../../../workspaces/api/guards/workspace.guard';
import { WorkspacePermissionsGuard } from '../../../workspaces/api/guards/workspace-permissions.guard';
import {
  CurrentWorkspace,
  RequirePermissions,
} from '../../../workspaces/api/decorators/workspace.decorator';
import type { ResearchContext } from '../../../../database/research-scope';
import { WorkspacePermission } from '../../../workspaces/business/permissions';
import { WorkloadService } from '../../business/services/workload.service';

@UseGuards(AuthGuard, WorkspaceGuard, WorkspacePermissionsGuard)
@Controller('weekly-plans/workload')
export class WorkloadController {
  constructor(private readonly workload: WorkloadService) {}

  @Get()
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'heavy_read' })
  @RequirePermissions(WorkspacePermission.PLAN_READ)
  read(
    @Query('date') date: string | undefined,
    @Query('from') from: string | undefined,
    @Query('to') to: string | undefined,
    @Query('capacityMinutes') capacityMinutes: string | undefined,
    @CurrentWorkspace() research: ResearchContext,
  ) {
    return this.workload.read({ date, from, to, capacityMinutes }, research);
  }
}
