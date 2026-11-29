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
  { name: WEEKLY_PLAN_MODEL, schema: weeklyPlanSchema },
  { name: GOAL_MODEL, schema: goalSchema },
  { name: ROADMAP_MODEL, schema: roadmapSchema },
  { name: SKILL_CATEGORY_MODEL, schema: skillCategorySchema },
  { name: RESEARCH_SKILL_MODEL, schema: researchSkillSchema },
  { name: SKILL_TREE_STATE_MODEL, schema: skillTreeStateSchema },
  { name: SUPERVISOR_MODEL, schema: supervisorSchema },
  { name: MEETING_MODEL, schema: meetingSchema },
];
const controlSchema = new Schema(
  { workspaceId: workspaceOwnership, revision: { type: Number, required: true, min: 0 } },
  { collection: '_application_control', strict: 'throw', autoCreate: false, autoIndex: false },
);
export const CORE_INDEXES = [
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
    // Mission 1 activates research DDL only in explicitly owned disposable test DBs.
    if (
      c.mode !== 'auth-test' ||
      this.connection.name !== c.database ||
      !/^phd_quest_auth_test_[a-f0-9]{32}$/.test(c.database) ||
      !(await this.connection
        .db!.collection<{ _id: string }>('_test_owner')
        .findOne({ _id: c.testOwner! }))
    )
      throw new Error('Research initialization requires an owned isolated test database.');
    const allowed = new Set<string>([
      ...CORE_COLLECTIONS,
      'auth_users',
      'auth_identities',
      'auth_sessions',
      'auth_tokens',
      'auth_rate_limits',
      'workspaces',
      'workspace_memberships',
      '_test_owner',
    ]);
    if (
      (await this.connection.db!.listCollections().toArray()).some((row) => !allowed.has(row.name))
    )
      throw new Error('Research initialization refused unrelated collections.');
    for (const name of CORE_COLLECTIONS)
      if (!(await this.connection.db!.listCollections({ name }).hasNext()))
        await this.connection.db!.createCollection(name);
    for (const index of CORE_INDEXES)
      await this.connection.collection(index.collection).createIndex(index.key, index.options);
  }
}
const repositories = [
  WeeklyPlansRepository,
  PlanningReferencesRepository,
  GoalsRepository,
  RoadmapRepository,
  SkillsRepository,
  MeetingsRepository,
];
const services = [
  WeeklyPlansService,
  WeeklyPlanningService,
  PlanningGoalsService,
  GoalsService,
  RoadmapService,
  ResearchSkillsService,
  MeetingsService,
  ResearchWriteService,
];
@Module({
  imports: [
    WorkspacesModule,
    MongooseModule.forFeature([
      ...RESEARCH_MODELS,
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
  exports: [...repositories, ...services, MongooseModule],
})
export class ResearchPersistenceModule {}
