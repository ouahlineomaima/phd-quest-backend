const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { DemoClient } = require('./client.cjs');
const { environment } = require('./config.cjs');
const { createAuthApplication } = require('../../dist-auth/auth/auth-application');
const { AuthClock } = require('../../dist-auth/auth/auth-settings');
const { getConnectionToken } = require('@nestjs/mongoose');
const {
  EMAIL_DELIVERY,
} = require('../../dist-auth/modules/email/business/services/email-delivery');
const { localDateAt } = require('../../dist-auth/common/application-clock');
const DAY = 86400000;
const shift = (date, days) =>
  new Date(Date.parse(date + 'T12:00:00Z') + days * DAY).toISOString().slice(0, 10);
const sunday = (date) => shift(date, -new Date(date + 'T12:00:00Z').getUTCDay());

async function seed(config, db) {
  const realNow = new Date(),
    today = localDateAt(realNow, 'Africa/Casablanca');
  const weeks = [-14, -7, 0].map((n) => shift(sunday(today), n));
  const clock = new AuthClock();
  let instant = new Date(weeks[0] + 'T08:00:00Z');
  clock.now = () => new Date(instant);
  const app = await createAuthApplication(environment(config), clock, false);
  const connection = app.get(getConnectionToken());
  const previousNow = connection.base.now;
  connection.base.now = () => clock.now();
  try {
    await app.listen(0, '127.0.0.1');
    const client = new DemoClient(await app.getUrl());
    await client.request('/auth/flow', {});
    await client.request('/auth/register', {
      email: config.email,
      displayName: 'Alex Morgan · UX Demo',
      password: config.password,
      passwordConfirmation: config.password,
    });
    const message = app.get(EMAIL_DELIVERY).messages.at(-1);
    const token = message?.text.match(/#token=([A-Za-z0-9_-]{43})/)?.[1];
    assert.ok(token, 'Synthetic verification email captured');
    await client.request('/auth/email/verify', { token });
    await client.login(config);
    await client.request('/research/initialization', {});
    const topics = [
      [
        'Map the research landscape',
        'Read a paper on reproducible research',
        'Extract methods and limitations',
      ],
      [
        'Develop the research question',
        'Compare evaluation methodologies',
        'Draft the study protocol',
      ],
      [
        'Prepare the pilot study',
        'Review participant recruitment criteria',
        'Refine the interview guide',
      ],
    ];
    const plans = [];
    for (let w = 0; w < weeks.length; w++) {
      const tasks = Array.from({ length: 7 }, (_, day) =>
        [0, 1].map((kind) => ({
          id: `week-${w}-day-${day}-${kind ? 'notes' : 'review'}`,
          date: shift(weeks[w], day),
          title: `${topics[w][kind + 1]}${day ? ' · ' + ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][day] : ''}`,
          description: kind
            ? 'Summarize findings, record open questions and update the evidence matrix.'
            : 'Read critically, capture the citation and identify implications for the pilot study.',
          estimatedMinutes: kind ? 20 : 25,
          xpReward: kind ? 10 : 15,
          priority: kind ? 'medium' : 'high',
          isOptional: day === 6 && kind === 1,
          deliverable: kind
            ? 'A concise synthesis note'
            : 'An annotated paper in the literature matrix',
        })),
      ).flat();
      const preview = await client.request('/weekly-plans/planning/preview', {
        kind: 'create-plan',
        requestId: randomUUID(),
        date: weeks[w],
        plan: { title: topics[w][0], notes: 'Synthetic UX review data — safe to edit.', tasks },
      });
      const result = await client.request('/weekly-plans/planning/confirm', {
        command: preview.command,
        revision: preview.revision,
        digest: preview.digest,
      });
      plans.push(result.plans[0]);
    }
    // Real transitions at historical instants produce the ledger and daily activity.
    for (const plan of plans) {
      for (const task of plan.tasks) {
        const age = Math.round((Date.parse(today) - Date.parse(task.date)) / DAY);
        const weekday = new Date(task.date + 'T12:00:00Z').getUTCDay();
        const completed = age >= 0 && (age <= 2 || (age >= 4 && weekday >= 1 && weekday <= 5));
        if (!completed || (age === 0 && task.id.endsWith('notes'))) continue;
        instant = age === 0 ? new Date(realNow - 60000) : new Date(task.date + 'T11:00:00Z');
        await client.patch(`/weekly-plans/${plan.id}/tasks/${task.id}/complete`, {
          actualMinutes: task.estimatedMinutes,
        });
      }
    }
    instant = new Date(realNow - 30000);
    const current = plans.at(-1),
      previous = plans.at(-2);
    const refs = (plan) => plan.tasks.map((task) => `${plan.weekId}:${task.id}`);
    const goal = (data) => client.request('/goals', { scope: 'research', ...data });
    const linked = await goal({
      title: 'Build a defensible literature synthesis',
      description: 'Connect evidence across weeks and identify the gap addressed by the pilot.',
      deliverable: 'Literature matrix and a two-page gap statement',
      linkedTaskIds: [...refs(previous).slice(2, 6), ...refs(current).slice(2, 8)],
    });
    const validated = await goal({
      title: 'Confirm the research environment',
      description: 'Reference manager, project folders and documentation workflow are ready.',
    });
    await client.patch(`/goals/${validated.id}/complete`, {});
    const active = await goal({
      title: 'Pilot protocol ready for supervisor review',
      description: 'Finalize sampling, consent materials and interview questions.',
      linkedTaskIds: refs(current).slice(-4),
      targetDate: shift(today, 7),
    });
    const hundred = await goal({
      title: 'Synthesize the completed methods readings',
      description: 'Task progress is complete; manual validation is still pending.',
      linkedTaskIds: refs(previous).filter((_, i) => i >= 2 && i <= 5),
    });
    const archived = await goal({
      title: 'Explore an alternative initial research direction',
      description: 'Retained for context after narrowing the project scope.',
    });
    await client.patch(`/goals/${archived.id}/archive`, {});
    for (const scope of ['weekly', 'monthly']) {
      await client.request('/goals', {
        scope,
        title:
          scope === 'weekly'
            ? 'Prepare a clear pilot-study brief'
            : 'Consolidate the research design',
        ...(scope === 'weekly' ? { weekId: current.weekId } : { month: today.slice(0, 7) }),
        description: 'Synthetic planning outcome with an explicit deliverable.',
        deliverable: 'Supervisor-ready research brief',
      });
    }
    let roadmap = await client.request('/roadmap');
    for (const checkpoint of roadmap[0].checkpoints) {
      await client.patch(`/roadmap/0/checkpoints/${checkpoint.id}`, {
        completed: true,
        evidence: 'Synthetic preparation checklist reviewed and confirmed.',
      });
    }
    await client.request('/roadmap/0/complete', { confirm: true });
    roadmap = await client.request('/roadmap');
    const checkpoint = roadmap[1].checkpoints[0];
    await client.patch(`/roadmap/1/checkpoints/${checkpoint.id}/goals`, {
      goalIds: [linked.id, validated.id],
    });
    await client.patch(`/roadmap/1/checkpoints/${checkpoint.id}`, {
      completed: true,
      evidence: 'Research question discussed with the supervisory team.',
    });
    if (roadmap[1].checkpoints[1])
      await client.patch(`/roadmap/1/checkpoints/${roadmap[1].checkpoints[1].id}/goals`, {
        goalIds: [active.id, hundred.id],
      });
    let tree = await client.request('/research-skills');
    for (let i = 0; i < Math.min(10, tree.skills.length); i++) {
      let skill = tree.skills[i];
      skill = await client.patch(
        `/research-skills/${skill.id}`,
        {
          associations: [
            { sourceType: 'weekly_task', sourceId: refs(previous)[2], targetLevel: 2 },
            { sourceType: 'research_goal', sourceId: linked.id, targetLevel: 3 },
          ],
        },
        skill,
      );
      // Refetch because mutations may return the full tree rather than the edited row.
      tree = await client.request('/research-skills');
      skill = tree.skills.find((row) => row.id === tree.skills[i].id);
      await client.patch(
        `/research-skills/${skill.id}/proficiency`,
        {
          level: (i % 4) + 1,
          confirm: true,
          justification:
            'Synthetic self-assessment supported by reading notes and pilot preparation.',
        },
        skill,
      );
      tree = await client.request('/research-skills');
      skill = tree.skills.find((row) => row.id === skill.id);
      if (i < 3)
        await client.request(
          `/research-skills/${skill.id}/evidence`,
          {
            title: 'Annotated methods synthesis',
            type: 'note',
            description: 'A synthetic evidence note linking practice to skill development.',
          },
          { record: skill },
        );
    }
    const supervisor = await client.request('/supervisors', {
      name: 'Dr. Taylor Reed',
      role: 'primary',
      institution: 'Example Research Institute',
      email: 'taylor.reed@example.test',
      notes: 'Synthetic supervisor — no real contact details.',
    });
    const co = await client.request('/supervisors', {
      name: 'Dr. Jordan Lee',
      role: 'co_supervisor',
      institution: 'Example Graduate School',
    });
    for (const [days, title, status] of [
      [-6, 'Research direction and literature review', 'completed'],
      [3, 'Pilot study protocol review', 'scheduled'],
      [10, 'Rescheduled methods workshop', 'cancelled'],
    ]) {
      let meeting = await client.request('/supervisor-meetings', {
        title,
        scheduledAt: shift(today, days) + 'T13:00:00Z',
        type: 'online',
        plannedDurationMinutes: 45,
        supervisorIds: [supervisor.id, co.id],
        location: 'Synthetic video meeting',
        goalIds: [linked.id],
        checkpointRefs: [
          {
            levelNumber: 1,
            checkpointId: checkpoint.id,
            checkpointIdentity: checkpoint.checkpointIdentity,
          },
        ],
        notes: {
          agenda: 'Review evidence, discuss research gaps and agree next actions.',
          discussion: days < 0 ? 'Compared research designs and clarified the pilot scope.' : '',
          decisions:
            days < 0 ? 'Prepare a small feasibility study before recruiting participants.' : '',
        },
      });
      meeting = await client.request(
        `/supervisor-meetings/${meeting.id}/actions`,
        {
          title: 'Refine the pilot interview guide',
          phase: 'post_meeting',
          status: days < 0 ? 'completed' : 'pending',
          dueDate: shift(today, 5),
          linkedTaskIds: [refs(current)[4]],
        },
        { record: meeting },
      );
      meeting = await client.request('/supervisor-meetings/' + meeting.id);
      if (status !== 'scheduled')
        await client.patch(`/supervisor-meetings/${meeting.id}/status`, { status }, meeting);
    }
    for (let i = 0; i < 8; i++) {
      const started = new Date(shift(today, -i) + 'T09:00:00Z');
      if (started >= instant) started.setTime(instant - 3600000);
      const seconds = i % 2 ? 1500 : 2100;
      await client.request('/focus-sessions', {
        sessionId: randomUUID(),
        mode: i % 2 ? 'countdown' : 'stopwatch',
        targetSeconds: i % 2 ? 1500 : null,
        startedAt: started.toISOString(),
        endedAt: new Date(+started + seconds * 1000).toISOString(),
        focusedSeconds: seconds,
        taskRef:
          i === 7
            ? null
            : (() => {
                const date = shift(today, -i),
                  plan = plans.find((p) => p.weekId <= date && shift(p.weekId, 6) >= date);
                return `${plan.weekId}:${plan.tasks.find((t) => t.date === date).id}`;
              })(),
        completionType: i % 2 ? 'target-reached' : 'stopped-early',
      });
    }
    // Keep fixture history but leave no active timer or setup session running.
    await client.request('/auth/logout', {});
    await db
      .collection('_auth_development')
      .updateOne(
        { _id: 'auth-dev', uxDemoOwner: config.owner },
        { $set: { seedState: 'complete', seededAt: realNow, anchorDate: today } },
      );
  } finally {
    await app.close();
    connection.base.now = previousNow;
  }
}
module.exports = { seed };
