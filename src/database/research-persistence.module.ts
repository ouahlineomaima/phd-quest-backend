import { WeeklyReviewsService } from '../modules/weekly-plans/business/services/weekly-reviews.service';
import { WeeklyReviewsRepository } from '../modules/weekly-plans/persistence/repositories/weekly-reviews.repository';
import { ResearchPreferencesService } from '../modules/research-preferences/business/services/research-preferences.service';
import { WorkloadRepository } from '../modules/weekly-plans/persistence/repositories/workload.repository';
import { WorkloadService } from '../modules/weekly-plans/business/services/workload.service';
import {
  ROADMAP_STATE_MODEL,
  roadmapStateSchema,
} from '../modules/roadmap/persistence/models/roadmap-state.model';
import { RoadmapManagementService } from '../modules/roadmap/business/services/roadmap-management.service';
import {
  CHALLENGE_MODEL,
  CHALLENGE_COLLECTIONS,
  CHALLENGE_INDEXES,
  challengeSchema,
} from '../modules/challenges/persistence/models/challenge.model';
import { ensureProductionBoundary, PRODUCTION_MARKER } from '../auth/production-boundary';
import { SECURITY_COLLECTION } from '../modules/auth/persistence/models/security-control';
import {
  XP_TRANSACTION_MODEL,
  xpTransactionSchema,
} from '../modules/gamification/persistence/models/xp-transaction.model';
import {
  DAILY_ACTIVITY_MODEL,
  dailyActivitySchema,
} from '../modules/daily-activity/persistence/models/daily-activity.model';
import {
  ACHIEVEMENT_MODEL,
  achievementSchema,
} from '../modules/achievements/persistence/models/achievement.model';
import {
  FOCUS_MODEL,
  focusSessionSchema,
} from '../modules/focus-sessions/persistence/models/focus-session.model';
import { GamificationRepository } from '../modules/gamification/persistence/repositories/gamification.repository';
import { DailyActivityRepository } from '../modules/daily-activity/persistence/repositories/daily-activity.repository';
import { AchievementsRepository } from '../modules/achievements/persistence/repositories/achievements.repository';
import { FocusSessionsRepository } from '../modules/focus-sessions/persistence/repositories/focus-sessions.repository';
import { DashboardRepository } from '../modules/dashboard/persistence/repositories/dashboard.repository';
import { BackupRepository } from '../modules/backup/persistence/repositories/backup.repository';
import { GoalMigrationRepository } from '../modules/goals/persistence/repositories/goal-migration.repository';
import { GamificationService } from '../modules/gamification/business/services/gamification.service';
import { DailyActivityService } from '../modules/daily-activity/business/services/daily-activity.service';
import { AchievementsService } from '../modules/achievements/business/services/achievements.service';
import { FocusSessionsService } from '../modules/focus-sessions/business/services/focus-sessions.service';
import { FocusLifecycleService } from '../modules/focus-sessions/business/services/focus-lifecycle.service';
import { DashboardService } from '../modules/dashboard/business/services/dashboard.service';
import { BackupService } from '../modules/backup/business/services/backup.service';
import { GoalMigrationService } from '../modules/goals/business/services/goal-migration.service';
import { RoadmapImportService } from '../modules/roadmap/business/services/roadmap-import.service';
import { TaskProgressService } from '../modules/weekly-plans/business/services/task-progress.service';
import { ResearchPreviewService } from './research-preview.service';
import { ResearchInitializationRepository } from '../modules/research-initialization/persistence/repositories/research-initialization.repository';
import { ResearchInitializationService } from '../modules/research-initialization/business/services/research-initialization.service';
import { ACTIVITY_COLLECTIONS } from './research-scope';
import {
  NOTICE_COLLECTIONS,
  NOTICE_INDEXES,
  noticeValidator,
} from '../modules/notifications/persistence/models/notification.model';
import { REALTIME_COLLECTIONS } from '../modules/realtime/persistence/models/realtime.model';
import {
  RESOURCE_INDEXES,
  RESOURCE_MODELS,
} from '../modules/resources/persistence/models/resource.model';
import { ResourcesRepository } from '../modules/resources/persistence/repositories/resources.repository';
import { ResourcesService } from '../modules/resources/business/services/resources.service';
import {
  SOCIAL_COLLECTIONS,
  SOCIAL_INDEXES,
} from '../modules/social/persistence/models/social.model';
import { ResourceImportService } from '../modules/resources/business/services/resource-import.service';
import { Injectable, Module } from '@nestjs/common';
import type { OnModuleInit } from '@nestjs/common';
import { InjectConnection, MongooseModule } from '@nestjs/mongoose';
import { Connection, Schema } from 'mongoose';
import { ConfigService } from '@nestjs/config';
import { AuthSettings, AuthClock } from '../auth/auth-settings';
import { WorkspacesModule } from '../modules/workspaces/workspaces.module';
import { CORE_COLLECTIONS, workspaceOwnership } from './research-scope';
import { ResearchWriteService } from './research-write.service';
import { ApplicationClock } from '../common/application-clock';
import {
  WEEKLY_PLAN_MODEL,
  weeklyPlanSchema,
} from '../modules/weekly-plans/persistence/models/weekly-plan.model';
import { GOAL_MODEL, goalSchema } from '../modules/goals/persistence/models/goal.model';
import { ROADMAP_MODEL, roadmapSchema } from '../modules/roadmap/persistence/models/roadmap.model';
import {
  SKILL_CATEGORY_MODEL,
  RESEARCH_SKILL_MODEL,
  SKILL_TREE_STATE_MODEL,
  skillCategorySchema,
  researchSkillSchema,
  skillTreeStateSchema,
} from '../modules/research-skills/persistence/models/research-skill.model';
import {
  SUPERVISOR_MODEL,
  MEETING_MODEL,
  supervisorSchema,
  meetingSchema,
} from '../modules/supervisor-meetings/persistence/models/meeting.model';
import { WeeklyPlansRepository } from '../modules/weekly-plans/persistence/repositories/weekly-plans.repository';
import { PlanningReferencesRepository } from '../modules/weekly-plans/persistence/repositories/planning-references.repository';
import { GoalsRepository } from '../modules/goals/persistence/repositories/goals.repository';
import { RoadmapRepository } from '../modules/roadmap/persistence/repositories/roadmap.repository';
import { SkillsRepository } from '../modules/research-skills/persistence/repositories/skills.repository';
import { MeetingsRepository } from '../modules/supervisor-meetings/persistence/repositories/meetings.repository';
import { WeeklyPlansService } from '../modules/weekly-plans/business/services/weekly-plans.service';
import { WeeklyPlanningService } from '../modules/weekly-plans/business/services/weekly-planning.service';
import { PlanningGoalsService } from '../modules/weekly-plans/business/services/planning-goals.service';
import { GoalsService } from '../modules/goals/business/services/goals.service';
import { RoadmapService } from '../modules/roadmap/business/services/roadmap.service';
import { ResearchSkillsService } from '../modules/research-skills/business/services/research-skills.service';
import { MeetingsService } from '../modules/supervisor-meetings/business/services/meetings.service';
export const RESEARCH_MODELS = [
  ...RESOURCE_MODELS,
  { name: WEEKLY_PLAN_MODEL, schema: weeklyPlanSchema },
  { name: GOAL_MODEL, schema: goalSchema },
  { name: ROADMAP_MODEL, schema: roadmapSchema },
  { name: ROADMAP_STATE_MODEL, schema: roadmapStateSchema },
  { name: SKILL_CATEGORY_MODEL, schema: skillCategorySchema },
  { name: RESEARCH_SKILL_MODEL, schema: researchSkillSchema },
  { name: SKILL_TREE_STATE_MODEL, schema: skillTreeStateSchema },
  { name: SUPERVISOR_MODEL, schema: supervisorSchema },
  { name: MEETING_MODEL, schema: meetingSchema },
];
export const ACTIVITY_MODELS = [
  { name: XP_TRANSACTION_MODEL, schema: xpTransactionSchema },
  { name: DAILY_ACTIVITY_MODEL, schema: dailyActivitySchema },
  { name: ACHIEVEMENT_MODEL, schema: achievementSchema },
  { name: FOCUS_MODEL, schema: focusSessionSchema },
];
export const ACTIVITY_INDEXES = [
  {
    collection: 'focus_sessions',
    key: { sessionId: 1 },
    options: { unique: true, name: 'focus_session_identity' },
  },
  {
    collection: 'focus_sessions',
    key: { userId: 1 },
    options: {
      unique: true,
      name: 'one_user_timer',
      partialFilterExpression: { activeSlot: 'workspace' },
    },
  },
  {
    collection: 'focus_sessions',
    key: { userId: 1, workspaceId: 1, endedAt: -1, sessionId: 1 },
    options: { name: 'focus_scoped_history' },
  },
  {
    collection: 'xp_transactions',
    key: { userId: 1, workspaceId: 1, sourceType: 1, sourceId: 1 },
    options: { unique: true, name: 'xp_user_workspace_source_unique' },
  },
  {
    collection: 'daily_activity',
    key: { userId: 1, workspaceId: 1, date: 1 },
    options: { unique: true, name: 'activity_user_workspace_date_unique' },
  },
  {
    collection: 'achievements',
    key: { userId: 1, workspaceId: 1, code: 1 },
    options: { unique: true, name: 'achievement_user_workspace_code_unique' },
  },
] as const;
const controlSchema = new Schema(
  {
    workspaceId: workspaceOwnership,
    revision: { type: Number, required: true, min: 0 },
    journeyInitialization: {
      type: new Schema(
        {
          templateVersion: { type: Number, enum: [1], required: true },
          source: { type: String, enum: ['explicit', 'restore', 'empty'], required: true },
          initializedAt: { type: Date, required: true },
        },
        { _id: false },
      ),
      required: false,
    },
  },
  { collection: '_application_control', strict: 'throw', autoCreate: false, autoIndex: false },
);
export const CORE_INDEXES = [
  ...RESOURCE_INDEXES,
  {
    collection: 'roadmap_state',
    key: { workspaceId: 1 },
    options: { unique: true, name: 'roadmap_state_workspace_unique' },
  },
  {
    collection: 'roadmap_levels',
    key: { workspaceId: 1, yearId: 1, order: 1 },
    options: {
      unique: true,
      name: 'roadmap_year_order_unique',
      partialFilterExpression: { phase: 'research' },
    },
  },
  {
    collection: 'weekly_plans',
    key: { workspaceId: 1, weekId: 1 },
    options: { unique: true, name: 'weekly_plan_workspace_week_unique' },
  },
  {
    collection: 'goals',
    key: { workspaceId: 1, status: 1, type: 1, targetDate: 1 },
    options: { name: 'goals_workspace_status' },
  },
  {
    collection: 'roadmap_levels',
    key: { workspaceId: 1, levelNumber: 1 },
    options: { unique: true, name: 'roadmap_workspace_level_unique' },
  },
  {
    collection: 'skill_categories',
    key: { workspaceId: 1, archivedAt: 1, sortOrder: 1 },
    options: { name: 'categories_workspace_order' },
  },
  {
    collection: 'research_skills',
    key: { workspaceId: 1, categoryId: 1, archivedAt: 1, sortOrder: 1 },
    options: { name: 'skills_workspace_category_order' },
  },
  {
    collection: 'skill_tree_state',
    key: { workspaceId: 1 },
    options: { unique: true, name: 'skill_tree_workspace_unique' },
  },
  {
    collection: 'supervisors',
    key: { workspaceId: 1, archivedAt: 1, name: 1 },
    options: { name: 'supervisors_workspace_name' },
  },
  {
    collection: 'supervisor_meetings',
    key: { workspaceId: 1, archivedAt: 1, scheduledAt: 1 },
    options: { name: 'meetings_workspace_date' },
  },
  {
    collection: 'supervisor_meetings',
    key: { workspaceId: 1, status: 1, scheduledAt: 1 },
    options: { name: 'meetings_workspace_status' },
  },
  {
    collection: 'supervisor_meetings',
    key: { workspaceId: 1, supervisorIds: 1, scheduledAt: 1 },
    options: { name: 'meetings_workspace_supervisors' },
  },
  {
    collection: 'supervisor_meetings',
    key: { workspaceId: 1, 'actions.status': 1, 'actions.dueDate': 1 },
    options: { name: 'meeting_actions_workspace_due' },
  },
  {
    collection: 'supervisor_meetings',
    key: { workspaceId: 1, 'actions.phase': 1 },
    options: { name: 'meeting_actions_workspace_phase' },
  },
  {
    collection: '_application_control',
    key: { workspaceId: 1 },
    options: { unique: true, name: 'workspace_revision_unique' },
  },
] as const;
@Injectable()
export class ResearchPersistenceInitialization implements OnModuleInit {
  constructor(
    @InjectConnection() private readonly connection: Connection,
    private readonly settings: AuthSettings,
  ) {}
  async onModuleInit() {
    const c = this.settings.value;
    if (this.connection.name !== c.database) throw new Error('Research database boundary refused.');
    const test =
      c.mode === 'auth-test' &&
      /^phd_quest_auth_test_[a-f0-9]{32}$/.test(c.database) &&
      !!(await this.connection
        .db!.collection<{ _id: string }>('_test_owner')
        .findOne({ _id: c.testOwner! }));
    const development =
      c.mode === 'auth-dev' &&
      ['phd_quest_auth_dev', 'phd_quest_ux_demo', 'phd_quest_social_acceptance'].includes(
        c.database,
      ) &&
      !!(await this.connection
        .db!.collection<{ _id: string; application: string; version: number }>('_auth_development')
        .findOne({
          _id: 'auth-dev',
          application: 'phd-quest-auth',
          version: 1,
          ...(c.database === 'phd_quest_ux_demo'
            ? { uxDemoOwner: { $type: 'string' }, fixtureVersion: 1 }
            : {}),
          ...(c.database === 'phd_quest_social_acceptance'
            ? { socialAcceptanceOwner: { $type: 'string' }, fixtureVersion: 1 }
            : {}),
        }));
    const production = c.mode === 'auth-production';
    if (production) await ensureProductionBoundary(this.connection, c);
    if (!test && !development && !production)
      throw new Error(
        'Research persistence requires an authorized isolated database and owner marker.',
      );
    const allowed = new Set<string>([
      ...REALTIME_COLLECTIONS,
      ...NOTICE_COLLECTIONS,
      SECURITY_COLLECTION,
      ...SOCIAL_COLLECTIONS,
      ...CORE_COLLECTIONS,
      ...CHALLENGE_COLLECTIONS,
      ...ACTIVITY_COLLECTIONS,
      'auth_users',
      'auth_identities',
      'auth_sessions',
      'auth_tokens',
      'auth_rate_limits',
      'workspaces',
      'workspace_memberships',
      '_test_owner',
      '_auth_development',
      ...(production ? [PRODUCTION_MARKER] : []),
    ]);
    if (
      (await this.connection.db!.listCollections().toArray()).some((row) => !allowed.has(row.name))
    )
      throw new Error('Research initialization refused unrelated collections.');
    for (const name of [
      ...CORE_COLLECTIONS,
      ...CHALLENGE_COLLECTIONS,
      ...ACTIVITY_COLLECTIONS,
      ...SOCIAL_COLLECTIONS,
      ...NOTICE_COLLECTIONS,
    ]) {
      const existing = await this.connection.db!.listCollections({ name }).next();
      if (!existing)
        await this.connection.db!.createCollection(
          name,
          NOTICE_COLLECTIONS.some((n) => n === name) ? { validator: noticeValidator(name) } : {},
        );
      else if (
        NOTICE_COLLECTIONS.some((n) => n === name) &&
        JSON.stringify('options' in existing ? existing.options?.validator : undefined) !==
          JSON.stringify(noticeValidator(name))
      )
        await this.connection.db!.command({
          collMod: name,
          validator: noticeValidator(name),
          validationLevel: 'strict',
          validationAction: 'error',
        });
    }
    for (const index of [...CORE_INDEXES, ...ACTIVITY_INDEXES])
      await this.connection.collection(index.collection).createIndex(index.key, index.options);
    for (const index of [...SOCIAL_INDEXES, ...NOTICE_INDEXES, ...CHALLENGE_INDEXES])
      await this.connection.collection(index.collection).createIndex(index.key, index.options);
  }
}
const repositories = [
  WeeklyReviewsRepository,
  WorkloadRepository,
  ResourcesRepository,
  WeeklyPlansRepository,
  PlanningReferencesRepository,
  GoalsRepository,
  RoadmapRepository,
  SkillsRepository,
  MeetingsRepository,
];
const services = [
  WeeklyReviewsService,
  WorkloadService,
  ResearchPreferencesService,
  ResourceImportService,
  ResourcesService,
  RoadmapManagementService,
  WeeklyPlansService,
  WeeklyPlanningService,
  PlanningGoalsService,
  GoalsService,
  RoadmapService,
  ResearchSkillsService,
  MeetingsService,
  ResearchWriteService,
  ResearchPreviewService,
  GamificationRepository,
  DailyActivityRepository,
  AchievementsRepository,
  FocusSessionsRepository,
  DashboardRepository,
  BackupRepository,
  GoalMigrationRepository,
  GamificationService,
  DailyActivityService,
  AchievementsService,
  FocusSessionsService,
  FocusLifecycleService,
  DashboardService,
  BackupService,
  GoalMigrationService,
  RoadmapImportService,
  TaskProgressService,
  ResearchInitializationRepository,
  ResearchInitializationService,
];
@Module({
  imports: [
    WorkspacesModule,
    MongooseModule.forFeature([
      ...RESEARCH_MODELS,
      { name: CHALLENGE_MODEL, schema: challengeSchema },
      ...ACTIVITY_MODELS,
      { name: 'WorkspaceApplicationControl', schema: controlSchema },
    ]),
  ],
  providers: [
    ...repositories,
    ...services,
    ResearchPersistenceInitialization,
    {
      provide: ApplicationClock,
      useFactory: (clock: AuthClock) => {
        const appClock = new ApplicationClock(
          new ConfigService({ APP_TIMEZONE: 'Africa/Casablanca' }),
        );
        appClock.now = () => clock.now();
        return appClock;
      },
      inject: [AuthClock],
    },
  ],
  exports: [...repositories, ...services, MongooseModule, ApplicationClock],
})
export class ResearchPersistenceModule {}
