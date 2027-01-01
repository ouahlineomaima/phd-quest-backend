import { AuthSettings } from '../../../../auth/auth-settings';
import {
  missingResearchScope,
  requireResearchScope,
  researchActivityFilter,
  researchActivityFields,
  requireResearchTransaction,
} from '../../../../database/research-scope';
import type { ResearchContext } from '../../../../database/research-scope';
import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model } from 'mongoose';
import { DAILY_ACTIVITY_MODEL } from '../models/daily-activity.model';
import { ActivityEvent, DailyActivityRecord } from '../interfaces/daily-activity.interface';
import { socialEvidence } from '../../../social/business/services/social-evidence';
import {
  reconcileRewards,
  protectedDates,
} from '../../../challenges/business/services/challenge-rewards';
@Injectable()
export class DailyActivityRepository {
  constructor(
    @InjectModel(DAILY_ACTIVITY_MODEL) private readonly model: Model<DailyActivityRecord>,
    private readonly settings: AuthSettings,
  ) {}

  async record(
    date: string,
    event: ActivityEvent,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);
    requireResearchTransaction(session);

    await this.model
      .updateOne(
        researchActivityFilter(research, { date }),
        {
          $setOnInsert: researchActivityFields(research, { date }),
          $inc: { taskCompletionCount: 1 },
          $min: { firstActivityAt: event.occurredAt },
          $max: { lastActivityAt: event.occurredAt },
          $push: { events: event },
        },
        { upsert: true, session, setDefaultsOnInsert: false, runValidators: true },
      )
      .exec();
    await socialEvidence(
      this.model.db,
      session,
      research,
      'streak',
      event.eventId,
      event.occurredAt,
      1,
    );
  }
  history(session: ClientSession, research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);

    return this.model
      .find(researchActivityFilter(research, { taskCompletionCount: { $gt: 0 } }))
      .select('date taskCompletionCount firstActivityAt lastActivityAt')
      .sort({ date: 1 })
      .session(session)
      .lean()
      .exec();
  }
  async rewards(session: ClientSession, research: ResearchContext, at: Date, timezone: string) {
    const state = await reconcileRewards(
      this.model.db,
      session,
      research,
      at,
      timezone,
      this.settings.value.notifications,
    );
    return { ...state, dates: await protectedDates(this.model.db, session, research) };
  }
}
