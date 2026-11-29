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
  controllers,
})(CoreTestModule);
async function coreHarness() {
  const h = await harness({}, [{ module: CoreTestModule }]);
  h.connection = h.app.get(getConnectionToken());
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
module.exports = { coreHarness, load, controllers };
