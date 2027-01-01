import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection } from 'mongoose';
import type { ClientSession } from 'mongoose';
import { ApplicationClock } from '../../../../common/application-clock';
import { calendarOrdinal } from '../../../../common/calendar';
import { requireResearchPermissions } from '../../../../database/research-scope';
import type { ResearchContext } from '../../../../database/research-scope';
import { WorkspacePermission } from '../../../workspaces/business/permissions';
import { weeklyCapacity } from '../../../daily-activity/business/services/personal-streak';
import { WorkloadRepository } from '../../persistence/repositories/workload.repository';
import type { WorkloadAnalytics } from '../../api/dtos/workload.dto';
import { DEFAULT_WEEKLY_CAPACITY, weeklyPeriod } from './planning-rules';
import {
  estimationAccuracy,
  forecastWorkload,
  estimatedPlanningBudget,
} from './workload-calculations';
import type { WorkloadTask } from './workload-calculations';

@Injectable()
export class WorkloadService {
  constructor(
    private readonly repository: WorkloadRepository,
    private readonly clock: ApplicationClock,
    @InjectConnection() private readonly connection: Connection,
  ) {}

  async projected(
    plans: Iterable<{ weekId: string; tasks: WorkloadTask[]; capacityMinutes?: number }>,
    research: ResearchContext,
    session: ClientSession,
  ) {
    requireResearchPermissions(research, [WorkspacePermission.PLAN_READ]);
    const at = this.clock.now(),
      currentWeekId = weeklyPeriod(this.clock.dateAt(at)).weekId;
    // A single global aggregate serves all proposed weeks; no history array leaves MongoDB.
    const history = await this.repository.history(
      currentWeekId,
      currentWeekId,
      currentWeekId,
      research,
      session,
    );
    const estimation = estimationAccuracy(
      history.totals[0] ?? {
        eligibleTaskCount: 0,
        eligibleWeekCount: 0,
        estimatedMinutes: 0,
        actualMinutes: 0,
      },
    );
    return {
      asOf: at.toISOString(),
      timezone: this.clock.timezone,
      currentWeekId,
      estimation,
      plans: [...plans].map((p) =>
        forecastWorkload(
          p.weekId,
          currentWeekId,
          p.tasks,
          p.capacityMinutes ?? DEFAULT_WEEKLY_CAPACITY,
          estimation,
        ),
      ),
    };
  }

  read(
    query: { date?: string; from?: string; to?: string; capacityMinutes?: string },
    research: ResearchContext,
  ): Promise<WorkloadAnalytics> {
    requireResearchPermissions(research, [WorkspacePermission.PLAN_READ]);
    for (const date of [query.date, query.from, query.to])
      if (date !== undefined && (typeof date !== 'string' || calendarOrdinal(date) === null))
        throw new BadRequestException('Choose real YYYY-MM-DD workload dates.');
    const at = this.clock.now(),
      today = this.clock.dateAt(at),
      currentWeekId = weeklyPeriod(today).weekId;
    const weekId = weeklyPeriod(query.date ?? today).weekId;
    const to = query.to ?? currentWeekId;
    const from =
      query.from ??
      new Date(Date.parse(to + 'T12:00:00Z') - 84 * 86400000).toISOString().slice(0, 10);
    const start = calendarOrdinal(from),
      end = calendarOrdinal(to);
    if (start === null || end === null || start > end || end - start > 366)
      throw new BadRequestException('Choose a valid workload chart range of at most 366 days.');
    const capacity =
      query.capacityMinutes === undefined ? undefined : Number(query.capacityMinutes);
    if (
      capacity !== undefined &&
      (!/^\d+$/.test(query.capacityMinutes!) ||
        !Number.isInteger(capacity) ||
        capacity < 0 ||
        capacity > 10080)
    )
      throw new BadRequestException('Capacity must be 0–10,080 whole minutes.');
    return this.connection.transaction(
      async (session) => {
        const history = await this.repository.history(currentWeekId, from, to, research, session);
        const estimation = estimationAccuracy(
          history.totals[0] ?? {
            eligibleTaskCount: 0,
            eligibleWeekCount: 0,
            estimatedMinutes: 0,
            actualMinutes: 0,
          },
        );
        const plan = await this.repository.plan(weekId, research, session);
        // Explicit saved capacities always win over a hypothetical/default capacity.
        const capacityMinutes = plan
          ? (plan.capacityMinutes ?? DEFAULT_WEEKLY_CAPACITY)
          : (capacity ?? (await weeklyCapacity(this.connection, research, session)));
        return {
          asOf: at.toISOString(),
          timezone: this.clock.timezone,
          currentWeekId,
          from,
          to,
          estimation,
          trends: history.trends,
          estimatedPlanningBudgetMinutes: estimatedPlanningBudget(
            capacityMinutes,
            estimation.factor,
          ),
          plan: forecastWorkload(
            weekId,
            currentWeekId,
            plan?.tasks ?? [],
            capacityMinutes,
            estimation,
          ),
        };
      },
      { readConcern: { level: 'snapshot' }, readPreference: 'primary' },
    );
  }
}
