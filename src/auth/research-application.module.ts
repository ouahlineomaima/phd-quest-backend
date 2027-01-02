import { WeeklyReviewsController } from '../modules/weekly-plans/api/controllers/weekly-reviews.controller';
import { ResearchPreferencesController } from '../modules/research-preferences/api/controllers/research-preferences.controller';
import { RoadmapManagementController } from '../modules/roadmap/api/controllers/roadmap-management.controller';
import { ActivityModule } from '../modules/activity/activity.module';
import { ChallengesModule } from '../modules/challenges/challenges.module';
import { ResourcesModule } from '../modules/resources/resources.module';
import { SocialModule } from '../modules/social/social.module';
import { RealtimeModule } from '../modules/realtime/realtime.module';
import { Module } from '@nestjs/common';
import { ResearchPersistenceModule } from '../database/research-persistence.module';
import { WorkspacesModule } from '../modules/workspaces/workspaces.module';
import { WeeklyPlansController } from '../modules/weekly-plans/api/controllers/weekly-plans.controller';
import { WorkloadController } from '../modules/weekly-plans/api/controllers/workload.controller';
import { WeeklyPlanningController } from '../modules/weekly-plans/api/controllers/weekly-planning.controller';
import { TaskProgressController } from '../modules/weekly-plans/api/controllers/task-progress.controller';
import { GoalsController } from '../modules/goals/api/controllers/goals.controller';
import { RoadmapController } from '../modules/roadmap/api/controllers/roadmap.controller';
import { RoadmapImportController } from '../modules/roadmap/api/controllers/roadmap-import.controller';
import { ResearchSkillsController } from '../modules/research-skills/api/controllers/research-skills.controller';
import {
  MeetingsController,
  SupervisorsController,
} from '../modules/supervisor-meetings/api/controllers/meetings.controller';
import { FocusSessionsController } from '../modules/focus-sessions/api/controllers/focus-sessions.controller';
import { GamificationController } from '../modules/gamification/api/controllers/gamification.controller';
import { AchievementsController } from '../modules/achievements/api/controllers/achievements.controller';
import { DashboardController } from '../modules/dashboard/api/controllers/dashboard.controller';
import { BackupController } from '../modules/backup/api/controllers/backup.controller';
import { ResearchInitializationController } from '../modules/research-initialization/api/controllers/research-initialization.controller';

// Explicit product surface. Legacy AppModule and internal objective/ownership
// migration controllers are deliberately absent; migration services remain reusable.
export const RESEARCH_CONTROLLERS = [
  WeeklyReviewsController,
  WorkloadController,
  ResearchPreferencesController,
  WeeklyPlansController,
  WeeklyPlanningController,
  TaskProgressController,
  GoalsController,
  RoadmapManagementController,
  RoadmapController,
  RoadmapImportController,
  ResearchSkillsController,
  MeetingsController,
  SupervisorsController,
  FocusSessionsController,
  GamificationController,
  AchievementsController,
  DashboardController,
  BackupController,
  ResearchInitializationController,
];
@Module({
  imports: [
    ResearchPersistenceModule,
    WorkspacesModule,
    ActivityModule,
    ChallengesModule,
    ResourcesModule,
    SocialModule,
    RealtimeModule,
  ],
  controllers: RESEARCH_CONTROLLERS,
})
export class AuthenticatedResearchModule {}
