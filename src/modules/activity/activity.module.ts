import { Module } from '@nestjs/common';
import { ResearchPersistenceModule } from '../../database/research-persistence.module';
import { WorkspacesModule } from '../workspaces/workspaces.module';
import { ActivityController } from './api/controllers/activity.controller';
import { ActivityService } from './business/services/activity.service';
import { ActivityRepository } from './persistence/repositories/activity.repository';

@Module({
  imports: [ResearchPersistenceModule, WorkspacesModule],
  controllers: [ActivityController],
  providers: [ActivityService, ActivityRepository],
})
export class ActivityModule {}
