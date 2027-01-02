import { weeklyPeriod } from '../../../weekly-plans/business/services/planning-rules';
import { ApplicationClock } from '../../../../common/application-clock';
import {
  personalStreakView,
  streakReminder,
} from '../../../daily-activity/business/services/personal-streak';
import { reconcileRewardOwner } from '../../../challenges/business/services/challenge-rewards';
import { Injectable } from '@nestjs/common';
import { AuthSettings } from '../../../../auth/auth-settings';
import { Types } from 'mongoose';
import type { ClientSession } from 'mongoose';
import { randomUUID } from 'node:crypto';
import { SocialRepository } from '../../../social/persistence/repositories/social.repository';
import type {
  NoticePreferences,
  ReminderJob,
  ReminderKind,
  NotificationTransition,
  ReminderSource,
} from '../../persistence/interfaces/notification.interface';
import {
  defaultPreferences,
  noticeKey,
  reminderSettings,
  reminderPolicyVersion,
  reminderChannels,
  reminderQuiet,
  scheduledTime,
  currentDate,
} from './notification-policy';
import { dayBoundaries, nextDate } from '../../../activity/business/services/activity-calendar';
import { insertResearchNotice } from './research-notifications';
import { WorkspacesRepository } from '../../../workspaces/persistence/repositories/workspaces.repository';
import type { Competition } from '../../../social/persistence/interfaces/social.interface';
import type { WorkspaceRecord } from '../../../workspaces/persistence/interfaces/workspace.interface';
import { WorkspaceType } from '../../../workspaces/persistence/enums/workspace.enums';

@Injectable()
export class RemindersService {
  private workspaceCursor: Types.ObjectId | undefined;
  constructor(
    private readonly repo: SocialRepository,
    private readonly memberships: WorkspacesRepository,
    private readonly settings: AuthSettings,
    private readonly calendar: ApplicationClock,
  ) {}
  private get jobs() {
    return this.repo.connection.collection<ReminderJob>('notification_reminders');
  }
  private async streakRisk(
    userId: string,
    workspaceId: string,
    now: Date,
    session?: ClientSession,
  ) {
    const owner = { userId, workspaceId },
      personal = await personalStreakView(
        this.repo.connection,
        owner,
        now,
        this.calendar.timezone,
        session,
      );
    const account = await this.repo.connection
      .collection('personal_challenge_credits')
      .findOne(
        { ...owner, challengeId: 'inventory', sourceId: 'streak_freeze' },
        { session, projection: { balance: 1 } },
      );
    return streakReminder(personal, Number(account?.balance ?? 0), this.calendar.dateAt(now));
  }
  private async preferences(userId: string, workspaceId: string, session?: ClientSession) {
    return (
      (await this.repo.connection
        .collection<NoticePreferences>('notification_preferences')
        .findOne({ _id: noticeKey(userId, workspaceId) }, { session })) ??
      defaultPreferences(userId, workspaceId)
    );
  }
  private enabled(prefs: NoticePreferences, kind: ReminderKind, timezone: string) {
    return (
      reminderSettings(prefs, timezone).enabled &&
      (prefs.reminders[kind] ?? true) &&
      Object.entries(reminderChannels(prefs, kind, timezone)).some(
        ([channel, enabled]) =>
          enabled &&
          (channel !== 'push' || this.settings.value.notifications.pushEnabled) &&
          (channel !== 'email' || this.settings.value.notifications.emailEnabled),
      )
    );
  }
  private async taskCount(workspaceId: string, date: string, session?: ClientSession) {
    const rows = await this.repo.connection
      .collection('weekly_plans')
      .aggregate<{ count: number }>(
        [
          {
            $match: {
              workspaceId: new Types.ObjectId(workspaceId),
              tasks: { $elemMatch: { date, status: 'pending' } },
            },
          },
          { $unwind: '$tasks' },
          { $match: { 'tasks.date': date, 'tasks.status': 'pending' } },
          { $count: 'count' },
        ],
        { session },
      )
      .toArray();
    return rows[0]?.count ?? 0;
  }
  async discover() {
    const connection = this.repo.connection;
    const workspaces = await connection
      .collection<WorkspaceRecord>('workspaces')
      .find({
        type: WorkspaceType.PERSONAL,
        ...(this.workspaceCursor ? { _id: { $gt: this.workspaceCursor } } : {}),
      })
      .sort({ _id: 1 })
      .limit(5)
      .toArray();
    if (!workspaces.length) {
      this.workspaceCursor = undefined;
      return;
    }
    for (const workspace of workspaces) {
      this.workspaceCursor = workspace._id;
      const userId = String(workspace.createdBy),
        workspaceId = String(workspace._id);
      const user = await connection
        .collection('auth_users')
        .findOne(
          { _id: workspace.createdBy, status: 'active', emailVerifiedAt: { $type: 'date' } },
          { projection: { timezone: 1 } },
        );
      if (!user) continue;
      const timezone = String(user.timezone),
        now = this.repo.clock.now(),
        prefs = await this.preferences(userId, workspaceId),
        settings = reminderSettings(prefs, timezone),
        today = currentDate(now, timezone),
        planned: ReminderJob[] = [];
      if (!settings.enabled) continue;
      const [, end] = dayBoundaries([today], timezone);
      if (this.enabled(prefs, 'tasks', timezone) && (await this.taskCount(workspaceId, today)) > 0)
        planned.push(
          this.job(
            userId,
            workspaceId,
            'tasks',
            today,
            'day:' + today,
            'Pending tasks for today',
            '/app/weekly-plan',
            scheduledTime(today, settings.rules.tasks.time, settings.timezone),
            end,
            prefs,
            timezone,
          ),
        );
      if (this.enabled(prefs, 'streak', timezone)) {
        const owner = { workspaceId, userId };
        await connection.transaction((s) =>
          reconcileRewardOwner(
            connection,
            s,
            owner,
            now,
            this.calendar.timezone,
            this.settings.value.notifications,
          ),
        );
        const risk = await this.streakRisk(userId, workspaceId, now);
        if (risk.eligible)
          planned.push(
            this.job(
              userId,
              workspaceId,
              'streak',
              today,
              'streak:' + today,
              risk.title,
              '/app/activity',
              scheduledTime(today, settings.rules.streak.time, settings.timezone),
              end,
              prefs,
              timezone,
            ),
          );
      }
      if (this.enabled(prefs, 'weekly', timezone)) {
        const week = weeklyPeriod(currentDate(now, settings.timezone));
        const plan = await connection.collection('weekly_plans').findOne(
          {
            workspaceId: new Types.ObjectId(workspaceId),
            weekId: week.weekId,
            'review.status': { $ne: 'completed' },
          },
          { projection: { title: 1, createdAt: 1 } },
        );
        const dueAt = scheduledTime(week.endDate, settings.rules.weekly.time, settings.timezone);
        if (plan && plan.createdAt instanceof Date && plan.createdAt <= dueAt)
          planned.push(
            this.job(
              userId,
              workspaceId,
              'weekly',
              String(plan._id),
              'week:' + week.weekId,
              String(plan.title),
              '/app/weekly-plan/' + String(plan._id) + '/review',
              dueAt,
              dayBoundaries([week.endDate], settings.timezone)[1],
              prefs,
              timezone,
            ),
          );
      }
      for (const kind of ['goals', 'meetings', 'competitions', 'levels', 'defense'] as const) {
        if (!this.enabled(prefs, kind, timezone)) continue;
        const maximum = Math.max(...settings.rules[kind].leadMinutes),
          horizon = new Date(now.getTime() + (maximum + 1440) * 60000),
          collection =
            kind === 'levels'
              ? 'roadmap_levels'
              : kind === 'defense'
                ? 'roadmap_state'
                : kind === 'goals'
                  ? 'goals'
                  : kind === 'meetings'
                    ? 'supervisor_meetings'
                    : 'competition_members';
        const cursorKey = 'scan:' + noticeKey(userId, workspaceId, kind),
          control = connection.collection<NotificationTransition>('notification_transitions'),
          cursor = await control.findOne({ _id: cursorKey });
        const eligible =
          kind === 'levels'
            ? {
                status: { $ne: 'completed' },
                targetDate: { $gte: today, $lte: nextDate(currentDate(horizon, timezone)) },
              }
            : kind === 'defense'
              ? {
                  defenseTargetDate: {
                    $gte: today,
                    $lte: nextDate(currentDate(horizon, timezone)),
                  },
                }
              : kind === 'goals'
                ? {
                    status: 'active',
                    targetDate: { $gte: today, $lte: nextDate(currentDate(horizon, timezone)) },
                  }
                : kind === 'meetings'
                  ? {
                      status: 'scheduled',
                      archivedAt: null,
                      scheduledAt: { $gt: now, $lte: horizon },
                    }
                  : {};
        const rows = await connection
          .collection<ReminderSource>(collection)
          .find({
            ...(kind === 'competitions'
              ? { userId, workspaceId, status: 'accepted' }
              : { workspaceId: workspace._id }),
            ...eligible,
            ...(cursor?.after ? { _id: { $gt: cursor.after } } : {}),
          })
          .sort({ _id: 1 })
          .limit(20)
          .toArray();
        if (rows.length === 20 || cursor?.after)
          await control.updateOne(
            { _id: cursorKey },
            { $set: { after: rows.length === 20 ? rows[rows.length - 1]._id : null } },
            { upsert: true },
          );
        const competitions =
          kind === 'competitions' && rows.length
            ? await this.repo
                .collection('competitions')
                .find({
                  _id: { $in: rows.map((r) => String(r.competitionId)) },
                  state: 'active',
                  endsAt: { $gt: now, $lte: horizon },
                })
                .limit(20)
                .toArray()
            : [];
        const indexed = new Map(competitions.map((c) => [c._id, c]));
        for (const row of rows)
          planned.push(
            ...(await this.candidates(
              kind,
              row,
              userId,
              workspaceId,
              timezone,
              prefs,
              undefined,
              kind === 'competitions'
                ? (indexed.get(String(row.competitionId)) ?? null)
                : undefined,
            )),
          );
      }
      const valid = planned.filter(
        (j) =>
          j.expiresAt > now &&
          j.dueAt < j.expiresAt &&
          j.dueAt.getTime() <= now.getTime() + 7 * 86400000 &&
          (!prefs.reminderChangedAt?.[j.kind] || j.dueAt >= prefs.reminderChangedAt[j.kind]!),
      );
      if (!valid.length) continue;
      const existing = new Map(
        (
          await this.jobs
            .find({ _id: { $in: valid.map((j) => j._id) } })
            .limit(valid.length)
            .toArray()
        ).map((j) => [j._id, j]),
      );
      const changes = valid.filter((j) => {
        const old = existing.get(j._id);
        return (
          !old ||
          old.state === 'obsolete' ||
          (old.state === 'pending' && old.scheduleVersion !== j.scheduleVersion)
        );
      });
      if (changes.length)
        await this.jobs.bulkWrite(
          changes.map((j) => {
            const old = existing.get(j._id);
            return old
              ? {
                  replaceOne: {
                    filter: { _id: j._id, state: { $in: ['pending', 'obsolete'] } },
                    replacement: j,
                  },
                }
              : {
                  updateOne: { filter: { _id: j._id }, update: { $setOnInsert: j }, upsert: true },
                };
          }),
          { ordered: false },
        );
    }
  }
  private job(
    userId: string,
    workspaceId: string,
    kind: ReminderKind,
    sourceId: string,
    sourceVersion: string,
    title: string,
    route: string,
    dueAt: Date,
    expiresAt: Date,
    prefs: NoticePreferences,
    timezone: string,
    leadMinutes?: number,
  ): ReminderJob {
    // A local-time/preference change does not create a second semantic occurrence.
    return {
      _id: noticeKey(
        userId,
        workspaceId,
        kind,
        kind === 'weekly' ? sourceVersion : sourceId,
        sourceVersion,
        String(leadMinutes ?? 'daily'),
      ),
      userId,
      workspaceId,
      kind,
      sourceId,
      sourceVersion,
      title,
      route,
      dueAt,
      expiresAt,
      state: 'pending',
      leaseUntil: null,
      leaseToken: null,
      scheduleVersion: reminderPolicyVersion(prefs, kind, timezone),
      ...(leadMinutes ? { leadMinutes } : {}),
    };
  }
  private async candidates(
    kind: ReminderKind,
    row: Record<string, unknown>,
    userId: string,
    workspaceId: string,
    timezone: string,
    prefs: NoticePreferences,
    session?: ClientSession,
    resolvedCompetition?: Competition | null,
  ): Promise<ReminderJob[]> {
    const sourceId = kind === 'defense' ? workspaceId : String(row._id),
      now = this.repo.clock.now(),
      settings = reminderSettings(prefs, timezone);
    let at: Date, expires: Date, version: string, title: string, route: string;
    if (kind === 'levels' || kind === 'defense') {
      const date = kind === 'levels' ? row.targetDate : row.defenseTargetDate;
      if (typeof date !== 'string' || (kind === 'levels' && row.status === 'completed')) return [];
      [at, expires] = dayBoundaries([date], settings.timezone);
      version = 'deadline:' + date;
      title =
        kind === 'levels'
          ? 'Level deadline: ' + String(row.title).slice(0, 120)
          : 'PhD Defense target approaching';
      route = kind === 'levels' ? '/app/roadmap?level=' + sourceId : '/app/roadmap';
    } else if (kind === 'goals') {
      if (row.status !== 'active' || typeof row.targetDate !== 'string') return [];
      [at, expires] = dayBoundaries([row.targetDate], timezone);
      version = 'deadline:' + row.targetDate;
      title = 'Goal deadline approaching';
      route = '/app/goals?goal=' + sourceId;
    } else if (kind === 'meetings') {
      if (row.status !== 'scheduled' || row.archivedAt || !(row.scheduledAt instanceof Date))
        return [];
      at = row.scheduledAt;
      expires = at;
      version = 'scheduled:' + at.toISOString();
      title = 'Upcoming supervisor meeting';
      route = '/app/supervisor-meetings';
    } else if (kind === 'competitions') {
      const competition =
        resolvedCompetition !== undefined
          ? resolvedCompetition
          : await this.repo
              .collection('competitions')
              .findOne({ _id: String(row.competitionId), state: 'active' }, { session });
      if (
        !competition ||
        competition.state !== 'active' ||
        competition.startsAt > now ||
        row.status !== 'accepted'
      )
        return [];
      at = competition.endsAt;
      expires = at;
      version = 'ends:' + at.toISOString();
      title = 'Competition deadline approaching';
      route = '/app/competitions?competition=' + competition._id;
    } else return [];
    return settings.rules[kind].leadMinutes
      .map((lead) =>
        this.job(
          userId,
          workspaceId,
          kind,
          sourceId,
          version,
          title,
          route,
          new Date(at.getTime() - lead * 60000),
          expires,
          prefs,
          timezone,
          lead,
        ),
      )
      .filter(
        (job) =>
          !['levels', 'defense'].includes(kind) ||
          job.dueAt >=
            new Date(
              ((kind === 'levels'
                ? row.targetDateChangedAt
                : row.defenseTargetChangedAt) as Date) ??
                (row.createdAt as Date) ??
                now,
            ),
      );
  }
  async current(
    job: ReminderJob,
    prefs: NoticePreferences,
    timezone: string,
    session: ClientSession,
  ) {
    const now = this.repo.clock.now();
    if (
      !this.enabled(prefs, job.kind, timezone) ||
      job.expiresAt <= now ||
      (job.state !== 'delivered' &&
        job.scheduleVersion !== reminderPolicyVersion(prefs, job.kind, timezone))
    )
      return false;
    if (job.kind === 'tasks')
      return (
        job.sourceId === currentDate(now, timezone) &&
        (await this.taskCount(job.workspaceId, job.sourceId, session)) > 0
      );
    if (job.kind === 'streak') {
      if (currentDate(now, timezone) !== job.sourceId) return false;
      await reconcileRewardOwner(
        this.repo.connection,
        session,
        { workspaceId: job.workspaceId, userId: job.userId },
        now,
        this.calendar.timezone,
        this.settings.value.notifications,
      );
      return (await this.streakRisk(job.userId, job.workspaceId, now, session)).eligible;
    }
    if (job.kind === 'weekly') {
      if (!Types.ObjectId.isValid(job.sourceId)) return false;
      const zone = reminderSettings(prefs, timezone).timezone;
      const week = weeklyPeriod(currentDate(now, zone));
      return (
        job.sourceVersion === 'week:' + week.weekId &&
        !!(await this.repo.connection.collection('weekly_plans').findOne(
          {
            _id: new Types.ObjectId(job.sourceId),
            workspaceId: new Types.ObjectId(job.workspaceId),
            weekId: week.weekId,
            'review.status': { $ne: 'completed' },
          },
          { session, projection: { _id: 1 } },
        ))
      );
    }
    const collection =
      job.kind === 'levels'
        ? 'roadmap_levels'
        : job.kind === 'defense'
          ? 'roadmap_state'
          : job.kind === 'goals'
            ? 'goals'
            : job.kind === 'meetings'
              ? 'supervisor_meetings'
              : 'competition_members';
    const row = await this.repo.connection.collection<ReminderSource>(collection).findOne(
      {
        ...(job.kind === 'defense'
          ? {}
          : { _id: job.kind === 'competitions' ? job.sourceId : new Types.ObjectId(job.sourceId) }),
        ...(job.kind === 'competitions'
          ? { userId: job.userId, workspaceId: job.workspaceId }
          : { workspaceId: new Types.ObjectId(job.workspaceId) }),
      },
      { session },
    );
    if (!row) return false;
    const candidates = await this.candidates(
      job.kind,
      row,
      job.userId,
      job.workspaceId,
      timezone,
      prefs,
      session,
    );
    const selected = candidates.find((c) => c._id === job._id);
    // Wake-up/quiet-hour catch-up keeps the most recent due lead, not a burst
    // of older reminders for the same event. Leads delivered on time remain distinct.
    return !!selected && !candidates.some((c) => c.dueAt <= now && c.dueAt > selected.dueAt);
  }
  private async content(job: ReminderJob, session: ClientSession) {
    if (job.kind === 'weekly')
      return {
        title: 'Time for your weekly review',
        description: 'Reflect on ' + job.title + '.',
      };
    if (job.kind === 'levels' || job.kind === 'defense') {
      const date = job.sourceVersion.slice('deadline:'.length);
      return {
        title: job.title,
        description:
          (job.kind === 'defense' ? 'Target date: ' : 'Due ') +
          new Intl.DateTimeFormat('en-GB', {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
            timeZone: 'UTC',
          }).format(new Date(date + 'T12:00:00Z')),
      };
    }
    if (job.kind === 'streak') {
      const risk = await this.streakRisk(
        job.userId,
        job.workspaceId,
        this.repo.clock.now(),
        session,
      );
      return { title: risk.title, description: risk.description };
    }
    if (job.kind === 'tasks') {
      const count = await this.taskCount(job.workspaceId, job.sourceId, session);
      return {
        title: count + ' unfinished ' + (count === 1 ? 'task' : 'tasks') + ' today',
        description:
          'Your daily research plan still has ' +
          count +
          ' ' +
          (count === 1 ? 'task' : 'tasks') +
          ' remaining.',
      };
    }
    if (job.kind === 'goals') {
      const row = await this.repo.connection.collection('goals').findOne(
        {
          _id: new Types.ObjectId(job.sourceId),
          workspaceId: new Types.ObjectId(job.workspaceId),
        },
        { session, projection: { linkedTaskIds: 1, title: 1 } },
      );
      const title = row?.title ? 'Goal deadline: ' + String(row.title).slice(0, 120) : job.title;
      const links = (row?.linkedTaskIds ?? []) as string[];
      if (!links.length)
        return {
          title,
          description:
            'Manual validation is outstanding. Review this goal; linked task progress is unavailable.',
        };
      const complete = await this.repo.connection
        .collection('weekly_plans')
        .aggregate<{ count: number }>(
          [
            {
              $match: {
                workspaceId: new Types.ObjectId(job.workspaceId),
                weekId: { $in: [...new Set(links.map((id) => id.split(':')[0]))] },
              },
            },
            { $unwind: '$tasks' },
            {
              $match: {
                $expr: { $in: [{ $concat: ['$weekId', ':', '$tasks.id'] }, links] },
                'tasks.status': 'completed',
              },
            },
            { $group: { _id: { $concat: ['$weekId', ':', '$tasks.id'] } } },
            { $count: 'count' },
          ],
          { session },
        )
        .toArray();
      const remaining = Math.max(0, links.length - (complete[0]?.count ?? 0));
      return {
        title,
        description: remaining
          ? remaining +
            ' linked ' +
            (remaining === 1 ? 'task remains' : 'tasks remain') +
            ' before manual validation.'
          : 'All linked tasks are complete. Ready for manual validation; no validation is automatic.',
      };
    }
    if (job.kind === 'meetings') {
      const meeting = await this.repo.connection.collection('supervisor_meetings').findOne(
        {
          _id: new Types.ObjectId(job.sourceId),
          workspaceId: new Types.ObjectId(job.workspaceId),
        },
        { session, projection: { title: 1 } },
      );
      return {
        title: meeting?.title
          ? 'Upcoming meeting: ' + String(meeting.title).slice(0, 120)
          : job.title,
        description: (job.leadMinutes ?? 0) + ' minutes before the scheduled meeting.',
      };
    }
    if (job.kind === 'competitions') {
      const member = await this.repo
        .collection('competition_members')
        .findOne(
          { _id: job.sourceId, userId: job.userId, workspaceId: job.workspaceId },
          { session },
        );
      const competition = member
        ? await this.repo
            .collection('competitions')
            .findOne({ _id: member.competitionId }, { session, projection: { title: 1 } })
        : null;
      return {
        title: competition?.title
          ? 'Competition deadline: ' + competition.title.slice(0, 120)
          : job.title,
        description: 'An ongoing competition is approaching its end.',
      };
    }
    return {
      title: job.title,
      description: (job.leadMinutes ?? 0) + ' minutes before the scheduled event.',
    };
  }
  async drain() {
    let handled = 0;
    for (let i = 0; i < 10; i++) {
      const now = this.repo.clock.now(),
        token = randomUUID();
      const job = await this.jobs.findOneAndUpdate(
        {
          dueAt: { $lte: now },
          $or: [{ state: 'pending' }, { state: 'processing', leaseUntil: { $lte: now } }],
        },
        {
          $set: {
            state: 'processing',
            leaseToken: token,
            leaseUntil: new Date(now.getTime() + 120000),
          },
        },
        { sort: { dueAt: 1, _id: 1 }, returnDocument: 'after' },
      );
      if (!job) break;
      handled++;
      await this.repo.read(async (session) => {
        if (
          !(await this.jobs.findOne(
            { _id: job._id, state: 'processing', leaseToken: token },
            { session },
          ))
        )
          return;
        const user = await this.repo.connection.collection('auth_users').findOne(
          {
            _id: new Types.ObjectId(job.userId),
            status: 'active',
            emailVerifiedAt: { $type: 'date' },
          },
          { session, projection: { timezone: 1 } },
        );
        const authorized =
            !!user &&
            (await this.memberships.fenceAuthorization(job.workspaceId, job.userId, session))
              .modifiedCount > 0,
          prefs = await this.preferences(job.userId, job.workspaceId, session),
          timezone = String(user?.timezone ?? 'UTC'),
          active = authorized && (await this.current(job, prefs, timezone, session));
        if (active && reminderQuiet(now, prefs, timezone)) {
          await this.jobs.updateOne(
            { _id: job._id, leaseToken: token },
            {
              $set: {
                state: 'pending',
                dueAt: new Date(now.getTime() + 30 * 60000),
                leaseToken: null,
                leaseUntil: null,
              },
            },
            { session },
          );
          return;
        }
        if (active) {
          const content = await this.content(job, session);
          await insertResearchNotice(
            this.repo.connection,
            session,
            job,
            {
              key: 'reminder:' + job._id,
              category: 'reminders',
              ...content,
              route: job.route,
              expiresAt: job.expiresAt,
              reminderKind: job.kind,
            },
            now,
            this.settings.value.notifications.pushEnabled,
            this.settings.value.notifications.emailEnabled,
          );
        }
        await this.jobs.updateOne(
          { _id: job._id, leaseToken: token },
          {
            $set: { state: active ? 'delivered' : 'obsolete', leaseUntil: null, leaseToken: null },
          },
          { session },
        );
      });
    }
    return { handled };
  }
}
