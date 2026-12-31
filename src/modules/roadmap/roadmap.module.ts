import { RoadmapManagementController } from './api/controllers/roadmap-management.controller';
import { RoadmapManagementService } from './business/services/roadmap-management.service';
import { ROADMAP_STATE_MODEL, roadmapStateSchema } from './persistence/models/roadmap-state.model';
import { AchievementsModule } from '../achievements/achievements.module';
import { GoalsModule } from '../goals/goals.module';
import { RoadmapImportService } from './business/services/roadmap-import.service';
import { RoadmapImportController } from './api/controllers/roadmap-import.controller';
import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { TimeModule } from '../../common/application-clock';
import { ROADMAP_MODEL, roadmapSchema } from './persistence/models/roadmap.model';
import { RoadmapRepository } from './persistence/repositories/roadmap.repository';
import { RoadmapService } from './business/services/roadmap.service';
import { RoadmapController } from './api/controllers/roadmap.controller';
@Module({
  imports: [
    AchievementsModule,
    GoalsModule,
    TimeModule,
    MongooseModule.forFeature([
      { name: ROADMAP_MODEL, schema: roadmapSchema },
      { name: ROADMAP_STATE_MODEL, schema: roadmapStateSchema },
    ]),
  ],
  providers: [RoadmapManagementService, RoadmapRepository, RoadmapService, RoadmapImportService],
  controllers: [RoadmapManagementController, RoadmapImportController, RoadmapController],
  exports: [RoadmapService, RoadmapRepository],
})
export class RoadmapModule {}
