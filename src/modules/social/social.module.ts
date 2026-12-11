import { Module } from '@nestjs/common';
import { WorkspacesModule } from '../workspaces/workspaces.module';
import { ResearchPersistenceModule } from '../../database/research-persistence.module';
import { SocialRepository } from './persistence/repositories/social.repository';
import { SocialStatisticsService } from './business/services/social-statistics.service';
import { SocialWorker } from './business/services/social-worker';
import { FriendsService } from '../friends/business/services/friends.service';
import { FriendsController } from '../friends/api/controllers/friends.controller';
import { CompetitionsService } from '../competitions/business/services/competitions.service';
import { CompetitionsController } from '../competitions/api/controllers/competitions.controller';
import { NotificationsService } from '../notifications/business/services/notifications.service';
import { NotificationDeliveryService } from '../notifications/business/services/notification-delivery.service';
import { NotificationsController } from '../notifications/api/controllers/notifications.controller';
@Module({
  imports: [WorkspacesModule, ResearchPersistenceModule],
  controllers: [FriendsController, CompetitionsController, NotificationsController],
  providers: [
    SocialRepository,
    SocialStatisticsService,
    SocialWorker,
    FriendsService,
    CompetitionsService,
    NotificationsService,
    NotificationDeliveryService,
  ],
})
export class SocialModule {}
