import { missingResearchScope, requireResearchScope } from '../../../../database/research-scope';
import type { ResearchContext } from '../../../../database/research-scope';
import { Injectable } from '@nestjs/common';
import { ClientSession } from 'mongoose';
import { ApplicationClock } from '../../../../common/application-clock';
import { DailyActivityRepository } from '../../persistence/repositories/daily-activity.repository';
import { ActivityEvent } from '../../persistence/interfaces/daily-activity.interface';
import { ActivitySummaryDto } from '../../api/dtos/activity-summary.dto';
import { streaks } from './streaks';
@Injectable()
export class DailyActivityService {
  constructor(
    private readonly repository: DailyActivityRepository,
    private readonly clock: ApplicationClock,
  ) {}
  record(
    event: ActivityEvent,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    return this.repository.record(this.clock.dateAt(event.occurredAt), event, session, research);
  }
  async summary(
    at: Date,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ): Promise<ActivitySummaryDto> {
    requireResearchScope(research);

    const history = await this.repository.history(session, research),
      date = this.clock.dateAt(at);
    const today = history.find((item) => item.date === date);
    const rewards = await this.repository.rewards(session, research, at, this.clock.timezone);
    return {
      ...streaks(
        history.map((item) => item.date),
        date,
        rewards.dates,
      ),
      freezeBalance: rewards.balance,
      longestActiveStreak: streaks(
        history.map((item) => item.date),
        date,
      ).longestStreak,
      freezeReconciliationPending: rewards.pending,
      todayActivity: {
        date,
        taskCompletionCount: today?.taskCompletionCount ?? 0,
        firstActivityAt: today?.firstActivityAt.toISOString() ?? null,
        lastActivityAt: today?.lastActivityAt.toISOString() ?? null,
      },
    };
  }
}
