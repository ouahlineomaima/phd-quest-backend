import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../../../auth/api/guards/auth.guard';
import { AuthPolicy, CurrentIdentity } from '../../../auth/api/decorators/auth-policy';
import type { AuthenticatedIdentity } from '../../../auth/api/contracts/auth-context';
import { FriendsService } from '../../business/services/friends.service';
import { SocialStatisticsService } from '../../../social/business/services/social-statistics.service';
import {
  DiscoveryDto,
  FriendRequestDto,
  FriendsQuery,
  LeaderboardQuery,
  VersionDto,
} from '../../../social/api/dtos/social.dto';
@Controller('friends')
@UseGuards(AuthGuard)
export class FriendsController {
  constructor(
    private readonly friends: FriendsService,
    private readonly stats: SocialStatisticsService,
  ) {}
  @Post('initialize')
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  initialize(@CurrentIdentity() identity: AuthenticatedIdentity) {
    return this.friends.initialize(identity);
  }
  @Post('discover')
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  discover(@Body() input: DiscoveryDto, @CurrentIdentity() identity: AuthenticatedIdentity) {
    return this.friends.discover(identity, input);
  }
  @Post('requests')
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  request(@Body() input: FriendRequestDto, @CurrentIdentity() identity: AuthenticatedIdentity) {
    return this.friends.request(identity, input);
  }
  @Get() @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' }) list(
    @Query() query: FriendsQuery,
    @CurrentIdentity() identity: AuthenticatedIdentity,
  ) {
    return this.friends.list(identity, query);
  }
  @Get('leaderboard')
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  leaderboard(
    @Query() query: LeaderboardQuery,
    @CurrentIdentity() identity: AuthenticatedIdentity,
  ) {
    return this.stats.leaderboard(identity, query);
  }
  @Get('summary')
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  summary(@CurrentIdentity() identity: AuthenticatedIdentity) {
    return this.friends.summary(identity);
  }
  @Get(':userId/profile')
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  profile(@Param('userId') id: string, @CurrentIdentity() identity: AuthenticatedIdentity) {
    return this.stats.profile(identity, id);
  }
  @Post(':id/accept')
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  accept(
    @Param('id') id: string,
    @Body() input: VersionDto,
    @CurrentIdentity() identity: AuthenticatedIdentity,
  ) {
    return this.friends.action(identity, id, 'accept', input.version);
  }
  @Post(':id/decline')
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  decline(
    @Param('id') id: string,
    @Body() input: VersionDto,
    @CurrentIdentity() identity: AuthenticatedIdentity,
  ) {
    return this.friends.action(identity, id, 'decline', input.version);
  }
  @Post(':id/cancel')
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  cancel(
    @Param('id') id: string,
    @Body() input: VersionDto,
    @CurrentIdentity() identity: AuthenticatedIdentity,
  ) {
    return this.friends.action(identity, id, 'cancel', input.version);
  }
  @Post(':id/remove')
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  remove(
    @Param('id') id: string,
    @Body() input: VersionDto,
    @CurrentIdentity() identity: AuthenticatedIdentity,
  ) {
    return this.friends.action(identity, id, 'remove', input.version);
  }
}
