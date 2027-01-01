import type { ClientSession, Connection } from 'mongoose';
import { Types } from 'mongoose';
import type { ResearchContext } from '../../../../database/research-scope';
import { requireResearchTransaction } from '../../../../database/research-scope';
import type { GoalRecord } from '../../../goals/persistence/interfaces/goal.interface';
import type { RoadmapLevel } from '../../../roadmap/persistence/interfaces/roadmap.interface';
import type { WeeklyPlanRecord } from '../../../weekly-plans/persistence/interfaces/weekly-plan.interface';
import type {
  NoticeCategory,
  NoticePreferences,
  ReminderKind,
  ResearchNotice,
  NotificationTransition,
} from '../../persistence/interfaces/notification.interface';
import type { NotificationJob } from '../../../social/persistence/interfaces/social.interface';
import {
  defaultPreferences,
  noticeKey,
  STREAK_MILESTONES,
  reminderChannels,
} from './notification-policy';
import { streaks } from '../../../daily-activity/business/services/streaks';
import { localDateAt } from '../../../../common/application-clock';
import type { SkillRecord } from '../../../research-skills/persistence/interfaces/skill.interface';
import { sourceKey } from '../../../research-skills/business/services/skill-rules';
import {
  SkillSourceType,
  TARGET_LEVELS,
} from '../../../research-skills/persistence/enums/skill.enums';
import { GoalStatus } from '../../../goals/persistence/enums/goal.enums';
import { TaskStatus } from '../../../weekly-plans/persistence/enums/task.enums';
import { RoadmapStatus } from '../../../roadmap/persistence/enums/roadmap.enums';

export interface NoticeState {
  historical?: boolean;
  revalidation?: boolean;
  ready: boolean;
  title: string;
  route: string;
  milestone?: boolean;
  completedObjectives?: number;
}
export type ResearchNoticeState = Map<string, NoticeState>;
export const noticeObservedWrite = (permissions: readonly string[]) =>
  permissions.some((p) =>
    /^(TASK_|GOAL_|CHECKPOINT_|ROADMAP_UPDATE|PLAN_UPDATE|SKILL_UPDATE)/.test(p),
  ) && !permissions.some((p) => /IMPORT|MIGRATE|INITIALIZE|BACKUP/.test(p));

/** Compact projections and scoped cursor batches; no per-goal queries.
 * Called only inside the existing authorized transaction, never by polling reads. */
export async function researchNoticeState(
  connection: Connection,
  session: ClientSession,
  context: Pick<ResearchContext, 'workspaceId'>,
): Promise<ResearchNoticeState> {
  requireResearchTransaction(session);
  const filter = { workspaceId: new Types.ObjectId(context.workspaceId) };
  const result: ResearchNoticeState = new Map();
  const goals: GoalRecord[] = [];
  const sources = new Set<string>();
  const skills: SkillRecord[] = [];
  for await (const skill of connection
    .collection<SkillRecord>('research_skills')
    .aggregate<SkillRecord>(
      [
        { $match: { ...filter, archivedAt: null } },
        {
          $lookup: {
            from: 'skill_categories',
            let: { category: '$categoryId' },
            pipeline: [
              {
                $match: {
                  ...filter,
                  archivedAt: null,
                  $expr: { $eq: [{ $toString: '$_id' }, '$$category'] },
                },
              },
              { $project: { _id: 1 } },
            ],
            as: 'category',
          },
        },
        { $match: { 'category.0': { $exists: true } } },
        { $project: { name: 1, proficiency: 1, associations: 1 } },
      ],
      { session, batchSize: 100 },
    )) {
    skills.push(skill);
    for (const link of skill.associations)
      if (link.sourceType === SkillSourceType.WeeklyTask) sources.add(link.sourceId);
  }
  for await (const goal of connection.collection<GoalRecord>('goals').find(filter, {
    session,
    projection: { title: 1, status: 1, completedAt: 1, linkedTaskIds: 1 },
    batchSize: 100,
  })) {
    goals.push(goal);
    for (const source of goal.linkedTaskIds ?? []) sources.add(source);
  }
  const taskStates = new Map<string, boolean>();
  const weekly: { id: string; title: string; goals: (string | null)[]; validated: boolean[] }[] =
    [];
  for await (const plan of connection.collection<WeeklyPlanRecord>('weekly_plans').find(filter, {
    session,
    projection: { weekId: 1, title: 1, 'tasks.id': 1, 'tasks.status': 1, objectiveDetails: 1 },
    batchSize: 50,
  })) {
    for (const task of plan.tasks) {
      const id = plan.weekId + ':' + task.id;
      if (sources.has(id)) taskStates.set(id, task.status === TaskStatus.Completed);
    }
    if (plan.objectiveDetails?.length)
      weekly.push({
        id: plan.weekId,
        title: plan.title,
        goals: plan.objectiveDetails.map((o) => o.goalId),
        validated: plan.objectiveDetails.map((o) => !!o.validatedAt),
      });
  }
  const validatedGoals = new Set<string>();
  const skillStates = new Map<string, { completed: boolean; levelId?: string }>();
  for (const [id, completed] of taskStates) skillStates.set('weekly_task:' + id, { completed });
  for (const goal of goals) {
    const ids = goal.linkedTaskIds ?? [],
      completed = ids.filter((id) => taskStates.get(id)).length;
    const validated =
      goal.status === GoalStatus.Completed ||
      (goal.status === GoalStatus.Archived && !!goal.completedAt);
    if (validated) validatedGoals.add(String(goal._id));
    skillStates.set('research_goal:' + String(goal._id), { completed: validated });
    result.set('goal:' + String(goal._id), {
      ready: goal.status === GoalStatus.Active && ids.length > 0 && completed === ids.length,
      title: goal.title,
      route: '/app/goals?goal=' + String(goal._id),
    });
  }
  for (const week of weekly)
    result.set('week:' + week.id, {
      ready: week.goals.every((id, i) => week.validated[i] || (!!id && validatedGoals.has(id))),
      title: week.title,
      route: '/app/weekly-plan',
      milestone: true,
      completedObjectives: week.goals.filter(
        (id, i) => week.validated[i] || (!!id && validatedGoals.has(id)),
      ).length,
    });
  for await (const level of connection
    .collection<RoadmapLevel>('roadmap_levels')
    .find(filter, { session, batchSize: 50 })) {
    const id = String(level._id),
      eligible =
        level.status === RoadmapStatus.Current ||
        (level.status === RoadmapStatus.Completed && !!level.needsRevalidation);
    const required = level.checkpoints.filter((c) => c.mandatory);
    result.set('level:' + id, {
      ready: eligible && required.length > 0 && required.every((c) => c.completed),
      title: level.title,
      route: '/app/roadmap',
      revalidation: !!level.completedAt,
    });
    result.set('level-completed:' + id, {
      ready: level.status === RoadmapStatus.Completed && !level.needsRevalidation,
      historical: !!level.completedAt,
      title: level.title,
      route: '/app/roadmap',
      milestone: true,
    });
    for (const checkpoint of level.checkpoints) {
      if (checkpoint.checkpointIdentity)
        skillStates.set(
          'roadmap_checkpoint:' +
            level.levelNumber +
            ':' +
            checkpoint.id +
            ':' +
            checkpoint.checkpointIdentity,
          { completed: checkpoint.completed, levelId: String(level._id) },
        );
      const key = id + ':' + (checkpoint.checkpointIdentity ?? checkpoint.id),
        ids = checkpoint.goalIds ?? [];
      result.set('checkpoint:' + key, {
        ready:
          (level.status === RoadmapStatus.Current || level.status === RoadmapStatus.Completed) &&
          !checkpoint.completed &&
          ids.length > 0 &&
          ids.every((id) => validatedGoals.has(id)),
        title: checkpoint.title,
        route: '/app/roadmap',
        revalidation: !!checkpoint.firstValidatedAt,
      });
      result.set('checkpoint-validated:' + key, {
        ready: checkpoint.completed,
        title: checkpoint.title,
        route: '/app/roadmap',
        milestone: true,
        historical: !!checkpoint.firstValidatedAt || !!checkpoint.validatedAt,
      });
    }
  }
  for (const skill of skills)
    for (const target of TARGET_LEVELS) {
      const links = skill.associations.filter((a) => a.targetLevel === target);
      const ready =
        target > skill.proficiency &&
        links.length > 0 &&
        links.every((a) => {
          const state = skillStates.get(sourceKey(a));
          return !!state?.completed && (!a.levelId || state.levelId === a.levelId);
        });
      result.set('skill:' + String(skill._id) + ':' + target, {
        ready,
        title: skill.name,
        route: '/app/skills',
      });
    }
  return result;
}

export async function insertResearchNotice(
  connection: Connection,
  session: ClientSession,
  context: Pick<ResearchContext, 'userId' | 'workspaceId'> & {
    identity?: ResearchContext['identity'];
  },
  input: {
    key: string;
    category: Exclude<NoticeCategory, 'social'>;
    title: string;
    description: string;
    route: string;
    expiresAt?: Date;
    reminderKind?: ReminderKind;
    positive?: boolean;
  },
  now: Date,
  pushEnabled = false,
  emailEnabled = false,
) {
  requireResearchTransaction(session);
  const prefs =
    (await connection
      .collection<NoticePreferences>('notification_preferences')
      .findOne({ _id: noticeKey(context.userId, context.workspaceId) }, { session })) ??
    defaultPreferences(context.userId, context.workspaceId);
  const channels = input.reminderKind
    ? reminderChannels(prefs, input.reminderKind)
    : prefs.categories[input.category];
  if (
    !Object.entries(channels).some(
      ([channel, enabled]) =>
        enabled && (channel !== 'push' || pushEnabled) && (channel !== 'email' || emailEnabled),
    )
  )
    return;
  const id = noticeKey(context.userId, context.workspaceId, input.key);
  const notice: ResearchNotice = {
    _id: id,
    recipient: context.userId,
    workspaceId: context.workspaceId,
    actor: context.userId,
    type:
      input.category === 'readiness'
        ? 'research-ready'
        : input.category === 'milestones'
          ? 'research-milestone'
          : 'research-reminder',
    category: input.category,
    ...(input.positive ? { positive: true } : {}),
    ...(context.identity?.presentationTab
      ? { originTab: context.identity.presentationTab, originSession: context.identity.sessionId }
      : {}),
    ...(input.reminderKind
      ? { reminderKind: input.reminderKind, inAppVisible: channels.inApp }
      : {}),
    reference: input.key,
    sourceKey: input.key,
    version: 1,
    title: input.title.slice(0, 160),
    description: input.description.slice(0, 500),
    route: input.route,
    createdAt: now,
    readAt: null,
    ...(input.expiresAt ? { expiresAt: input.expiresAt } : {}),
  };
  const inserted = await connection
    .collection<ResearchNotice>('notifications')
    .updateOne({ _id: id }, { $setOnInsert: notice }, { session, upsert: true });
  if (!inserted.upsertedCount) return;
  for (const channel of ['email', 'push'] as const)
    if (channels[channel] && (channel === 'push' ? pushEnabled : emailEnabled))
      await connection.collection<NotificationJob>('notification_outbox').insertOne(
        {
          _id: noticeKey(id, channel),
          notificationId: id,
          workspaceId: context.workspaceId,
          channel,
          ...(input.reminderKind ? { reminderKind: input.reminderKind } : {}),
          state: 'pending',
          attempts: 0,
          nextAttemptAt: now,
          leaseUntil: null,
          leaseToken: null,
          createdAt: now,
          deliveredAt: null,
        },
        { session },
      );
}

export async function publishResearchTransitions(
  connection: Connection,
  session: ClientSession,
  context: ResearchContext,
  before: ResearchNoticeState,
  after: ResearchNoticeState,
  now: Date,
  permissions: readonly string[] = [],
  pushEnabled = false,
  emailEnabled = false,
) {
  const states: ResearchNoticeState = new Map(
    [...before].map(([key, state]) => [key, { ...state, ready: false }] as const),
  );
  for (const [key, state] of after) states.set(key, state);
  for (const [key, state] of states) {
    const prior = before.get(key);
    if (!prior || prior.ready === state.ready) continue; // New/imported/restored entities never replay historical milestones.
    if (state.milestone && !state.ready) continue;
    if (
      key.startsWith('week:') &&
      !permissions.includes('GOAL_VALIDATE') &&
      (state.completedObjectives ?? 0) <= (prior.completedObjectives ?? 0)
    )
      continue;
    const repeat = !!state.milestone && !!prior.historical;
    const category = state.milestone && !repeat ? 'milestones' : 'readiness';
    // Readiness can recur after a genuine loss of eligibility; persisted transition versions
    // remain independent of import timestamps and never change research edit versions.
    const transitionId = noticeKey(context.workspaceId, key);
    if (!state.ready) {
      const previous = await connection
        .collection<NotificationTransition>('notification_transitions')
        .findOneAndUpdate(
          { _id: 'transition:' + transitionId },
          { $set: { ready: false } },
          { session, returnDocument: 'before' },
        );
      if (previous?.version)
        await connection
          .collection<ResearchNotice>('notifications')
          .updateOne(
            { _id: noticeKey(context.userId, context.workspaceId, key + ':' + previous.version) },
            { $set: { obsoleteAt: now } },
            { session },
          );
      continue;
    }
    const record = await connection
      .collection<NotificationTransition>('notification_transitions')
      .findOneAndUpdate(
        { _id: 'transition:' + transitionId },
        {
          $inc: { version: 1 },
          $set: { ready: true },
          $setOnInsert: {
            userId: context.userId,
            workspaceId: context.workspaceId,
            kind: 'transition',
          },
        },
        { session, upsert: true, returnDocument: 'after' },
      );
    const description = repeat
      ? 'Revalidation saved. Historical completion and rewards are preserved.'
      : state.revalidation && !state.milestone
        ? 'Ready for revalidation. Review and confirm manually.'
        : key.startsWith('week:')
          ? 'All weekly objectives are validated.'
          : key.startsWith('checkpoint-validated:')
            ? 'Checkpoint validated.'
            : key.startsWith('level-completed:')
              ? 'Level completed.'
              : key.startsWith('skill:')
                ? 'Linked target activities are complete. Review proficiency.'
                : 'Ready for your manual validation.';
    await insertResearchNotice(
      connection,
      session,
      context,
      {
        key: state.milestone && !repeat ? key : key + ':' + record!.version,
        category,
        title:
          state.revalidation && !state.milestone
            ? 'Ready for revalidation: ' + state.title
            : state.title,
        positive: repeat,
        description,
        route: state.route,
      },
      now,
      pushEnabled,
      emailEnabled,
    );
  }
}

export async function streakMilestoneState(
  connection: Connection,
  session: ClientSession,
  context: ResearchContext,
  now: Date,
  timezone: string,
) {
  const today = localDateAt(now, timezone);
  const dates = await connection
    .collection('daily_activity')
    .find(
      {
        workspaceId: new Types.ObjectId(context.workspaceId),
        userId: new Types.ObjectId(context.userId),
        taskCompletionCount: { $gt: 0 },
        date: { $lte: today },
      },
      { session, projection: { date: 1 } },
    )
    .sort({ date: -1 })
    .limit(366)
    .toArray();
  return streaks(
    dates.map((d) => String(d.date)),
    today,
    (
      await connection
        .collection('personal_challenge_credits')
        .find(
          {
            workspaceId: context.workspaceId,
            userId: context.userId,
            kind: 'freeze-consumption',
            date: { $lte: today },
          },
          { session, projection: { date: 1 } },
        )
        .sort({ date: -1 })
        .limit(366)
        .toArray()
    ).map((d) => String(d.date)),
  ).currentStreak;
}
export async function publishStreakMilestones(
  connection: Connection,
  session: ClientSession,
  context: ResearchContext,
  before: number,
  after: number,
  now: Date,
  pushEnabled = false,
  emailEnabled = false,
) {
  for (const days of STREAK_MILESTONES)
    if (before < days && after >= days)
      await insertResearchNotice(
        connection,
        session,
        context,
        {
          key: 'streak:' + days,
          category: 'milestones',
          title: days + '-day research streak',
          description: 'Your consistent research activity is worth celebrating.',
          route: '/app/activity',
        },
        now,
        pushEnabled,
        emailEnabled,
      );
}
