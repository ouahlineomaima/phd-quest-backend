import { BadRequestException, Injectable } from '@nestjs/common';
import { ApplicationClock } from '../../../../common/application-clock';
import { requireResearchPermissions } from '../../../../database/research-scope';
import type { ResearchContext } from '../../../../database/research-scope';
import { WorkspacePermission } from '../../../workspaces/business/permissions';
import { sundayWeek } from '../../../dashboard/business/services/sunday-week';
import { ActivityRepository } from '../../persistence/repositories/activity.repository';
import type {
  ActivityDay,
  ActivityMetrics,
  ActivityEventsQuery,
  RecordedEventType,
} from '../../api/dtos/activity.dto';
import { activityDate, activityDates, dayBoundaries } from './activity-calendar';

export const ACTIVITY_READ_PERMISSIONS = [
  WorkspacePermission.PROGRESS_READ,
  WorkspacePermission.PLAN_READ,
  WorkspacePermission.FOCUS_READ,
  WorkspacePermission.GOAL_READ,
  WorkspacePermission.ROADMAP_READ,
] as const;
const emptyMetrics = (): ActivityMetrics => ({
  xpEarned: 0,
  tasksCompleted: 0,
  focusSeconds: 0,
  goalValidations: 0,
  checkpointValidations: 0,
});
const keys: Record<RecordedEventType, keyof ActivityMetrics> = {
  xp: 'xpEarned',
  task: 'tasksCompleted',
  focus: 'focusSeconds',
  goal: 'goalValidations',
  checkpoint: 'checkpointValidations',
};
@Injectable()
export class ActivityService {
  constructor(
    private readonly repository: ActivityRepository,
    private readonly clock: ApplicationClock,
  ) {}

  async daily(from: string, to: string, research: ResearchContext) {
    requireResearchPermissions(research, ACTIVITY_READ_PERMISSIONS);
    const dates = activityDates(from, to),
      at = this.clock.now(),
      today = this.clock.dateAt(at);
    const boundaries = dayBoundaries(dates, this.clock.timezone);
    const metrics = new Map(dates.map((date) => [date, emptyMetrics()]));
    const firstDates: Partial<Record<RecordedEventType | 'streak', string | null>> = {};
    // Sequential commands: bounded database aggregates, never collection materialization.
    for (const type of Object.keys(keys) as RecordedEventType[]) {
      const result = await this.repository.buckets(type, boundaries, research, at);
      firstDates[type] = result.firstAt ? this.clock.dateAt(result.firstAt) : null;
      const indices = new Map(boundaries.map((boundary, i) => [boundary.getTime(), i]));
      for (const bucket of result.days) {
        const index = indices.get(bucket._id.getTime());
        if (index !== undefined && index < dates.length)
          metrics.get(dates[index])![keys[type]] = bucket.value;
      }
    }
    const streak = await this.repository.streaks(
      from,
      to,
      today,
      research,
      at,
      this.clock.timezone,
    );
    const protectedDays = new Set(await this.repository.protected(from, to, research));
    const restDays = new Set(await this.repository.restDays(from, to, research)),
      weeklyPeriods = await this.repository.weeklyPeriods(from, to, today, research);
    firstDates.streak = streak.firstDate;
    const earliest =
      Object.values(firstDates)
        .filter((date): date is string => !!date)
        .sort()[0] ?? null;
    const active = new Set(streak.dates);
    const days: ActivityDay[] = dates.map((date) => {
      const period =
        date > today
          ? 'future'
          : earliest === null
            ? 'no-history'
            : date < earliest
              ? 'before-history'
              : 'elapsed';
      const weeklyStreak = weeklyPeriods.find((w) => w.from <= date && w.to >= date);
      return {
        date,
        ...(weeklyStreak ? { weeklyStreak } : {}),
        streakRestDay: date < today && restDays.has(date) && !active.has(date),
        streakProtectedWeek: weeklyStreak?.status === 'protected',
        streakProtected:
          !weeklyStreak && date < today && protectedDays.has(date) && !active.has(date),
        period,
        eligibleForConsistency: period === 'elapsed',
        streakEligible:
          date > today || earliest === null || date < earliest ? null : active.has(date),
        metrics: period === 'elapsed' ? metrics.get(date)! : null,
      };
    });
    const totals = emptyMetrics();
    for (const day of days)
      if (day.metrics) for (const key of Object.values(keys)) totals[key] += day.metrics[key];
    const eligibleDays = days.filter((day) => day.eligibleForConsistency).length;
    const activeDays = days.filter((day) => day.streakEligible === true).length;
    return {
      meta: {
        asOf: at.toISOString(),
        timezone: this.clock.timezone,
        today,
        from,
        to,
        inclusive: true,
        weekStartsOn: 0,
        maxRangeDays: 366,
        journeyStart: {
          date: earliest,
          basis: earliest ? 'earliest-retained-activity' : 'unavailable',
        },
        availableFrom: earliest,
        availableThrough: earliest ? today : null,
        coverage: {
          completeHistory: false,
          zeroMeaning: 'no-retained-dated-records',
          firstRecordedDates: firstDates,
          taskHistory: 'first-markers-or-task-xp-receipts',
          validationHistory: 'retained-first-markers-only',
          focusDuration: 'measured-seconds-at-session-end',
        },
      },
      streak: {
        currentStreak: streak.currentStreak,
        longestStreak: streak.longestStreak,
        mode: streak.mode,
        unit: streak.unit,
      },
      consistency: {
        activeDays,
        eligibleDays,
        percentage: eligibleDays ? Math.round((activeDays / eligibleDays) * 10000) / 100 : null,
      },
      totals,
      days,
    };
  }
  history(page: number, pageSize: number, research: ResearchContext, mode?: 'daily' | 'weekly') {
    requireResearchPermissions(research, ACTIVITY_READ_PERMISSIONS);
    if (
      (mode !== undefined && !['daily', 'weekly'].includes(mode)) ||
      !Number.isInteger(page) ||
      page < 1 ||
      page > 100000 ||
      !Number.isInteger(pageSize) ||
      pageSize < 1 ||
      pageSize > 20
    )
      throw new BadRequestException('Invalid streak history pagination.');
    return this.repository.streakHistory(
      page,
      pageSize,
      research,
      this.clock.now(),
      this.clock.timezone,
      mode,
    );
  }
  async summary(year: string, research: ResearchContext) {
    if (!/^\d{4}$/.test(year) || Number(year) < 1900 || Number(year) > 9998)
      throw new BadRequestException('Year must be an integer from 1900 to 9998.');
    const result = await this.daily(year + '-01-01', year + '-12-31', research);
    const { days: _days, ...summary } = result;
    return { ...summary, year: Number(year), currentWeek: sundayWeek(result.meta.today) };
  }
  async detail(date: string, research: ResearchContext) {
    const { days, ...result } = await this.daily(activityDate(date), date, research);
    return { ...result, day: days[0] };
  }
  async events(date: string, query: ActivityEventsQuery, research: ResearchContext) {
    requireResearchPermissions(research, ACTIVITY_READ_PERMISSIONS);
    activityDate(date);
    // Also guard direct service calls; DTO validation covers HTTP callers.
    if (
      !['all', ...Object.keys(keys)].includes(query.type) ||
      !Number.isInteger(query.page) ||
      query.page < 1 ||
      query.page > 100000 ||
      !Number.isInteger(query.pageSize) ||
      query.pageSize < 1 ||
      query.pageSize > 50
    )
      throw new BadRequestException('Invalid activity event pagination or type.');
    const at = this.clock.now(),
      boundaries = dayBoundaries([date], this.clock.timezone);
    const result = await this.repository.events(
      query.type,
      boundaries[0],
      boundaries[1],
      query.page,
      query.pageSize,
      research,
      at,
    );
    const totalPages = Math.ceil(result.total / query.pageSize);
    return {
      meta: { date, asOf: at.toISOString(), timezone: this.clock.timezone, type: query.type },
      items: result.items.map((item) => ({ ...item, occurredAt: item.occurredAt.toISOString() })),
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total: result.total,
        totalPages,
        hasPrevious: query.page > 1,
        hasNext: query.page < totalPages,
      },
    };
  }
}
