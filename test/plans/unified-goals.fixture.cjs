const createdAt = '2026-11-01T10:00:00.000Z',
  updatedAt = '2026-11-20T10:00:00.000Z';
function task(id, date, objectiveId) {
  return {
    id,
    date,
    objectiveId,
    title: 'Task ' + id,
    description: 'Original task description',
    estimatedMinutes: 30,
    xpReward: 8,
    priority: 'medium',
    isOptional: false,
    deliverable: 'Research notes',
    actualMinutes: 0,
    status: 'pending',
    completedAt: null,
    firstCompletedAt: null,
  };
}
function plan(id = '111111111111111111111111', weekId = '2026-11-01') {
  return {
    id,
    schemaVersion: 1,
    weekId,
    startDate: weekId,
    endDate: new Date(Date.parse(weekId + 'T12:00:00Z') + 6 * 86400000).toISOString().slice(0, 10),
    title: 'Legacy research week',
    objectives: ['Independent outcome'],
    objectiveDetails: [
      {
        id: 'same-local-id',
        title: 'Independent outcome',
        description: 'Preserve this description',
        deliverable: 'Preserve this deliverable',
        goalId: null,
        validatedAt: '2026-11-10T10:00:00.000Z',
        firstValidatedAt: '2026-11-09T10:00:00.000Z',
      },
    ],
    tasks: [task('explicit-task', weekId, 'same-local-id')],
    notes: 'Keep plan notes',
    createdAt,
    updatedAt,
  };
}
function goal(overrides = {}) {
  return {
    id: '333333333333333333333333',
    title: 'Broader research outcome',
    description: 'Existing research description',
    type: 'research',
    status: 'active',
    targetDate: null,
    relatedWeekId: null,
    relatedRoadmapLevel: null,
    linkedTaskIds: [],
    completedAt: null,
    firstCompletedAt: null,
    createdAt,
    updatedAt,
    ...overrides,
  };
}
module.exports = { plan, goal, task };
