import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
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
import { ChallengesService, CHALLENGE_READ } from '../../business/services/challenges.service';
import {
  ChallengeFieldsDto,
  ChallengePageQuery,
  CreateChallengeDto,
  ManualChallengeProgressDto,
} from '../dtos/challenge.dto';
@UseGuards(AuthGuard, WorkspaceGuard, WorkspacePermissionsGuard)
@Controller('challenges')
export class ChallengesController {
  constructor(private readonly service: ChallengesService) {}
  @Get('rewards/:id/payments')
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  @RequirePermissions(...CHALLENGE_READ)
  payments(
    @Param('id') id: string,
    @Query() query: ChallengePageQuery,
    @CurrentWorkspace() context: ResearchContext,
  ) {
    return this.service.rewardPayments(id, query, context);
  }
  @Get('policy')
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  @RequirePermissions(...CHALLENGE_READ)
  policy() {
    return this.service.policy();
  }
  @Get()
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  @RequirePermissions(...CHALLENGE_READ)
  list(@Query() query: ChallengePageQuery, @CurrentWorkspace() context: ResearchContext) {
    return this.service.list(query, context);
  }
  @Get('rewards')
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  @RequirePermissions(...CHALLENGE_READ)
  rewards(@Query() query: ChallengePageQuery, @CurrentWorkspace() context: ResearchContext) {
    return this.service.rewards(query, context);
  }
  @Post('synchronize')
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(P.PLAN_UPDATE, ...CHALLENGE_READ)
  sync(@CurrentWorkspace() context: ResearchContext) {
    return this.service.reconcile(context);
  }
  @Post()
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(P.PLAN_UPDATE, ...CHALLENGE_READ)
  create(@Body() input: CreateChallengeDto, @CurrentWorkspace() context: ResearchContext) {
    return this.service.create(input, context);
  }
  @Patch(':id')
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(P.PLAN_UPDATE, ...CHALLENGE_READ)
  edit(
    @Param('id') id: string,
    @Body() input: ChallengeFieldsDto,
    @Headers('if-match') version: string | undefined,
    @CurrentWorkspace() context: ResearchContext,
  ) {
    return this.service.mutate(id, 'edit', input, version, context);
  }
  @Post(':id/cancel')
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(P.PLAN_UPDATE, ...CHALLENGE_READ)
  cancel(
    @Param('id') id: string,
    @Headers('if-match') version: string | undefined,
    @CurrentWorkspace() context: ResearchContext,
  ) {
    return this.service.mutate(id, 'cancel', null, version, context);
  }
  @Post(':id/progress')
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(P.PLAN_UPDATE, ...CHALLENGE_READ)
  progress(
    @Param('id') id: string,
    @Body() input: ManualChallengeProgressDto,
    @Headers('if-match') version: string | undefined,
    @CurrentWorkspace() context: ResearchContext,
  ) {
    return this.service.updateProgress(id, input, version, context);
  }
  @Post(':id/complete')
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(P.PLAN_UPDATE, ...CHALLENGE_READ)
  complete(
    @Param('id') id: string,
    @Headers('if-match') version: string | undefined,
    @CurrentWorkspace() context: ResearchContext,
  ) {
    return this.service.mutate(id, 'complete', null, version, context);
  }
}
