import { Body, Controller, Get, Param, Post, Patch, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../../../auth/api/guards/auth.guard';
import { AuthPolicy, CurrentIdentity } from '../../../auth/api/decorators/auth-policy';
import type { AuthenticatedIdentity } from '../../../auth/api/contracts/auth-context';
import { CompetitionsService } from '../../business/services/competitions.service';
import {
  CompetitionDto,
  EditCompetitionDto,
  CompetitionQuery,
  VersionDto,
  InviteDto,
  SocialPage,
} from '../../../social/api/dtos/social.dto';
@Controller('competitions')
@UseGuards(AuthGuard)
export class CompetitionsController {
  constructor(private readonly competitions: CompetitionsService) {}
  @Get() @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' }) list(
    @Query() query: CompetitionQuery,
    @CurrentIdentity() identity: AuthenticatedIdentity,
  ) {
    return this.competitions.list(identity, query);
  }
  @Post() @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' }) create(
    @Body() input: CompetitionDto,
    @CurrentIdentity() identity: AuthenticatedIdentity,
  ) {
    return this.competitions.create(identity, input);
  }
  @Get('summary')
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  summary(@CurrentIdentity() identity: AuthenticatedIdentity) {
    return this.competitions.summary(identity);
  }
  @Get(':id') @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' }) detail(
    @Param('id') id: string,
    @CurrentIdentity() identity: AuthenticatedIdentity,
    @Query() query: SocialPage,
  ) {
    return this.competitions.detail(identity, id, query.page, query.pageSize);
  }
  @Patch(':id') @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' }) edit(
    @Param('id') id: string,
    @Body() input: EditCompetitionDto,
    @CurrentIdentity() identity: AuthenticatedIdentity,
  ) {
    return this.competitions.edit(identity, id, input);
  }
  @Post(':id/invitations')
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  invite(
    @Param('id') id: string,
    @Body() input: InviteDto,
    @CurrentIdentity() identity: AuthenticatedIdentity,
  ) {
    return this.competitions.invite(identity, id, input.userId, input.version);
  }
  @Post(':id/accept')
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  accept(
    @Param('id') id: string,
    @Body() input: VersionDto,
    @CurrentIdentity() identity: AuthenticatedIdentity,
  ) {
    return this.competitions.respond(identity, id, 'accept', input.version, input.acceptHighStakes);
  }
  @Post(':id/decline')
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  decline(
    @Param('id') id: string,
    @Body() input: VersionDto,
    @CurrentIdentity() identity: AuthenticatedIdentity,
  ) {
    return this.competitions.respond(identity, id, 'decline', input.version);
  }
  @Post(':id/cancel')
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  cancel(
    @Param('id') id: string,
    @Body() input: VersionDto,
    @CurrentIdentity() identity: AuthenticatedIdentity,
  ) {
    return this.competitions.cancel(identity, id, input.version);
  }
  @Post(':id/withdraw')
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  withdraw(@Param('id') id: string, @CurrentIdentity() identity: AuthenticatedIdentity) {
    return this.competitions.withdraw(identity, id);
  }
  @Post(':id/reconcile')
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  reconcile(@Param('id') id: string, @CurrentIdentity() identity: AuthenticatedIdentity) {
    return this.competitions.reconcile(identity, id);
  }
}
