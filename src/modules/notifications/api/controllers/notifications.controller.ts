import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
  ConflictException,
} from '@nestjs/common';
import { AuthGuard } from '../../../auth/api/guards/auth.guard';
import { AuthPolicy, CurrentIdentity } from '../../../auth/api/decorators/auth-policy';
import type { AuthenticatedIdentity } from '../../../auth/api/contracts/auth-context';
import { NotificationsService } from '../../business/services/notifications.service';
import { FriendsService } from '../../../friends/business/services/friends.service';
import { CompetitionsService } from '../../../competitions/business/services/competitions.service';
import {
  NotificationQuery,
  ReadNotificationDto,
  NotificationActionDto,
  VictoryClaimDto,
} from '../../../social/api/dtos/social.dto';
@Controller('notifications')
@UseGuards(AuthGuard)
export class NotificationsController {
  constructor(
    private readonly notifications: NotificationsService,
    private readonly friends: FriendsService,
    private readonly competitions: CompetitionsService,
  ) {}
  @Get('victories/boundary')
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  boundary() {
    return this.notifications.celebrationBoundary();
  }
  @Post('victories/claim')
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  async victories(
    @Body() input: VictoryClaimDto,
    @CurrentIdentity() identity: AuthenticatedIdentity,
  ) {
    await this.competitions.reconcileVictories(identity);
    return this.notifications.claimVictories(identity, input.since);
  }
  @Get() @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' }) list(
    @Query() query: NotificationQuery,
    @CurrentIdentity() identity: AuthenticatedIdentity,
  ) {
    return this.notifications.list(identity, query);
  }
  @Get('unread-count') @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' }) unread(
    @CurrentIdentity() identity: AuthenticatedIdentity,
  ) {
    return this.notifications.unread(identity);
  }
  @Get(':id/context') @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' }) context(
    @Param('id') id: string,
    @CurrentIdentity() identity: AuthenticatedIdentity,
  ) {
    return this.notifications.context(identity, id);
  }
  @Post('read-all') @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' }) all(
    @CurrentIdentity() identity: AuthenticatedIdentity,
  ) {
    return this.notifications.readAll(identity);
  }
  @Post(':id/read-state')
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  read(
    @Param('id') id: string,
    @Body() input: ReadNotificationDto,
    @CurrentIdentity() identity: AuthenticatedIdentity,
  ) {
    return this.notifications.read(identity, id, input.state);
  }
  @Post(':id/action')
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  async action(
    @Param('id') id: string,
    @Body() input: NotificationActionDto,
    @CurrentIdentity() identity: AuthenticatedIdentity,
  ) {
    const row = await this.notifications.owned(identity, id);
    if (row.version !== input.version)
      throw new ConflictException('This notification refers to an outdated invitation.');
    if (row.type === 'friend-request')
      return this.friends.action(identity, row.reference, input.action, row.version);
    if (row.type === 'competition-invitation' && input.action !== 'cancel')
      return this.competitions.respond(identity, row.reference, input.action, row.version);
    throw new ConflictException('This notification no longer offers that action.');
  }
}
