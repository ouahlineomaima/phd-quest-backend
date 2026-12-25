const { Module } = require('@nestjs/common');
const { getConnectionToken } = require('@nestjs/mongoose');
const { harness, verified } = require('../auth/helpers.cjs');
const root = '../../dist-auth/';
const load = (path, name) => require(root + path)[name];
const ResearchPersistenceModule = load(
  'database/research-persistence.module',
  'ResearchPersistenceModule',
);
const controllers = [
  [
    'research-initialization/api/controllers/research-initialization.controller',
    'ResearchInitializationController',
  ],
  ['weekly-plans/api/controllers/task-progress.controller', 'TaskProgressController'],
  ['focus-sessions/api/controllers/focus-sessions.controller', 'FocusSessionsController'],
  ['gamification/api/controllers/gamification.controller', 'GamificationController'],
  ['achievements/api/controllers/achievements.controller', 'AchievementsController'],
  ['dashboard/api/controllers/dashboard.controller', 'DashboardController'],
  ['backup/api/controllers/backup.controller', 'BackupController'],
  ['roadmap/api/controllers/roadmap-import.controller', 'RoadmapImportController'],
  ['goals/api/controllers/goal-migration.controller', 'GoalMigrationController'],
  ['weekly-plans/api/controllers/weekly-plans.controller', 'WeeklyPlansController'],
  ['weekly-plans/api/controllers/weekly-planning.controller', 'WeeklyPlanningController'],
  ['goals/api/controllers/goals.controller', 'GoalsController'],
  ['roadmap/api/controllers/roadmap.controller', 'RoadmapController'],
  ['research-skills/api/controllers/research-skills.controller', 'ResearchSkillsController'],
  ['supervisor-meetings/api/controllers/meetings.controller', 'MeetingsController'],
  ['supervisor-meetings/api/controllers/meetings.controller', 'SupervisorsController'],
].map(([path, name]) => load('modules/' + path, name));
class CoreTestModule {}
Module({
  imports: [
    ResearchPersistenceModule,
    load('modules/workspaces/workspaces.module', 'WorkspacesModule'),
  ],
  controllers: [
    load('modules/goals/api/controllers/goal-migration.controller', 'GoalMigrationController'),
  ],
})(CoreTestModule);
async function coreHarness(internalMigration = false, targetUri, authEnvironment = {}) {
  const h = await harness(
    { AUTH_RATE_SESSION_IP: '1000', AUTH_RATE_SESSION_ACCOUNT: '1000', ...authEnvironment },
    [...(internalMigration ? [{ module: CoreTestModule }] : [])],
    targetUri,
  );
  h.connection = h.app.get(getConnectionToken());
  // Synthetic time must also govern model timestamps in this owned test process.
  const previousNow = h.connection.base.now;
  h.connection.base.now = () => h.clock.now();
  const close = h.close;
  h.close = async () => {
    try {
      await close();
    } finally {
      h.connection.base.now = previousNow;
    }
  };
  h.get = (path, name) => h.app.get(load(path, name));
  h.writer = h.get('database/research-write.service', 'ResearchWriteService');
  h.actor = async (email) => {
    const client = h.client();
    await verified(h, client, email);
    const sessions = h.get('modules/auth/business/services/session.service', 'SessionService');
    const token = [...client.jar].find(([name]) => name.includes('session'))?.[1];
    const { identity } = await sessions.resolve(token, false);
    const context = await h
      .get('modules/workspaces/business/services/workspaces.service', 'WorkspacesService')
      .resolve(identity);
    return { client, context };
  };
  return h;
}
module.exports = { coreHarness, load, controllers, CoreTestModule };
