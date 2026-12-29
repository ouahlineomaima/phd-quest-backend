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
import { NotificationPreferencesService } from '../notifications/business/services/notification-preferences.service';
import { RemindersService } from '../notifications/business/services/reminders.service';
import {
  PushDeliveryService,
  PUSH_SENDER,
  defaultPushSender,
} from '../notifications/business/services/push-delivery.service';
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
    NotificationPreferencesService,
    RemindersService,
    PushDeliveryService,
    { provide: PUSH_SENDER, useValue: defaultPushSender },
  ],
})
export class SocialModule {}
