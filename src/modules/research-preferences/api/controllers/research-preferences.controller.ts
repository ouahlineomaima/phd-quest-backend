import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../../../auth/api/guards/auth.guard';
import { AuthPolicy } from '../../../auth/api/decorators/auth-policy';
import { WorkspaceGuard } from '../../../workspaces/api/guards/workspace.guard';
import { WorkspacePermissionsGuard } from '../../../workspaces/api/guards/workspace-permissions.guard';
import {
  CurrentWorkspace,
  RequirePermissions,
} from '../../../workspaces/api/decorators/workspace.decorator';
import type { ResearchContext } from '../../../../database/research-scope';
import { WorkspacePermission as P } from '../../../workspaces/business/permissions';
import { CHALLENGE_READ } from '../../../challenges/business/services/challenges.service';
import { ResearchPreferencesService } from '../../business/services/research-preferences.service';
import {
  ResearchPreferencesDto,
  CancelStreakPreferenceDto,
} from '../dtos/research-preferences.dto';
@Controller('research-preferences')
@UseGuards(AuthGuard, WorkspaceGuard, WorkspacePermissionsGuard)
export class ResearchPreferencesController {
  constructor(private readonly service: ResearchPreferencesService) {}
  @Get()
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  @RequirePermissions(...CHALLENGE_READ)
  get(@CurrentWorkspace() c: ResearchContext) {
    return this.service.get(c);
  }
  @Post()
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(P.PLAN_UPDATE, ...CHALLENGE_READ)
  save(@Body() b: ResearchPreferencesDto, @CurrentWorkspace() c: ResearchContext) {
    return this.service.save(b, c);
  }
  @Post('cancel-upcoming')
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(P.PLAN_UPDATE, ...CHALLENGE_READ)
  cancel(@Body() b: CancelStreakPreferenceDto, @CurrentWorkspace() c: ResearchContext) {
    return this.service.cancel(b.revision, c);
  }
}
