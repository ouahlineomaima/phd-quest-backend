import { AchievementsModule } from '../achievements/achievements.module';
import { RoadmapModule } from '../roadmap/roadmap.module';
import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { WEEKLY_PLAN_MODEL, weeklyPlanSchema } from './persistence/models/weekly-plan.model';
import { WeeklyPlansRepository } from './persistence/repositories/weekly-plans.repository';
import { WeeklyPlansController } from './api/controllers/weekly-plans.controller';
import { WeeklyPlansService } from './business/services/weekly-plans.service';
import { TaskProgressService } from './business/services/task-progress.service';
import { TaskProgressController } from './api/controllers/task-progress.controller';
import { GamificationModule } from '../gamification/gamification.module';
import { DailyActivityModule } from '../daily-activity/daily-activity.module';
import { TimeModule } from '../../common/application-clock';
import { GoalsModule } from '../goals/goals.module';
import { WeeklyPlanningController } from './api/controllers/weekly-planning.controller';
import { WeeklyPlanningService } from './business/services/weekly-planning.service';
import { PlanningGoalsService } from './business/services/planning-goals.service';
import { PlanningReferencesRepository } from './persistence/repositories/planning-references.repository';
import { WorkloadRepository } from './persistence/repositories/workload.repository';
import { WorkloadService } from './business/services/workload.service';
import { WorkloadController } from './api/controllers/workload.controller';

@Module({
  imports: [
    RoadmapModule,
    AchievementsModule,
    GoalsModule,
    TimeModule,
    GamificationModule,
    DailyActivityModule,
    MongooseModule.forFeature([{ name: WEEKLY_PLAN_MODEL, schema: weeklyPlanSchema }]),
  ],
  controllers: [
    WorkloadController,
    WeeklyPlanningController,
    WeeklyPlansController,
    TaskProgressController,
  ],
  providers: [
    WorkloadRepository,
    WorkloadService,
    WeeklyPlansRepository,
    WeeklyPlansService,
    TaskProgressService,
    WeeklyPlanningService,
    PlanningGoalsService,
    PlanningReferencesRepository,
  ],
})
export class WeeklyPlansModule {}
