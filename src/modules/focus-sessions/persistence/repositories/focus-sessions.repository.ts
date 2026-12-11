import {
  missingResearchScope,
  requireResearchScope,
  researchFilter,
  researchActivityFilter,
  researchActivityFields,
  researchChanges,
  researchPublicRecord,
  requireResearchTransaction,
} from '../../../../database/research-scope';
import type { ResearchContext } from '../../../../database/research-scope';
import { WeeklyPlanRecord } from '../../../weekly-plans/persistence/interfaces/weekly-plan.interface';
import { FocusMode, FocusCompletion } from '../enums/focus.enums';
import { localDateAt } from '../../../../common/application-clock';
import { Injectable } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model } from 'mongoose';
import { FOCUS_MODEL } from '../models/focus-session.model';
import { FocusSession } from '../interfaces/focus-session.interface';
import { editFilter, editUpdate } from '../../../../database/edit-version';
import { FocusState } from '../enums/focus.enums';
import { socialFocusChange } from '../../../social/business/services/social-evidence';
import type { FocusHistoryQuery } from '../../api/dtos/focus-session.dto';
@Injectable()
export class FocusSessionsRepository {
  constructor(
    @InjectModel(FOCUS_MODEL) private readonly model: Model<FocusSession>,
    @InjectConnection() private readonly connection: Connection,
  ) {}

  editable(
    sessionId: string,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    return this.model
      .findOne(researchActivityFilter(research, { sessionId }))
      .select('-workspaceId -userId -__v')
      .session(session)
      .lean()
      .exec();
  }
  hasActiveForUser(session: ClientSession, research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);
    return this.model.exists({ userId: research.userId, activeSlot: 'workspace' }).session(session);
  }
  current(session: ClientSession, research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);

    return this.model
      .findOne(researchActivityFilter(research, { activeSlot: 'workspace' }))
      .session(session)
      .lean()
      .exec();
  }
  async updateLifecycle(
    row: FocusSession & { _id: { toString(): string } },
    fields: object,
    session: ClientSession,
    stopped = false,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);
    requireResearchTransaction(session);

    const saved = await this.model
      .findOneAndUpdate(
        researchActivityFilter(research, editFilter(row)),
        editUpdate({
          $set: researchChanges(fields),
          ...(stopped ? { $unset: { activeSlot: 1 } } : {}),
        }),
        { new: true, session, projection: { workspaceId: 0, userId: 0, __v: 0 } },
      )
      .lean()
      .exec();
    if (saved) await socialFocusChange(this.connection, session, research, row, saved);
    return saved;
  }
  heartbeat(
    sessionId: string,
    fields: object,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);
    requireResearchTransaction(session);

    return this.model
      .findOneAndUpdate(
        researchActivityFilter(research, { sessionId, state: FocusState.Running }),
        { $set: researchChanges(fields) },
        { new: true, session },
      )
      .lean()
      .exec();
  }
  addTaskMinutes(
    taskRef: string,
    minutes: number,
    at: Date,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);
    requireResearchTransaction(session);

    const [weekId, id] = taskRef.split(':');
    return this.connection
      .collection('weekly_plans')
      .updateOne(
        researchFilter(research, { weekId, 'tasks.id': id }),
        { $inc: { 'tasks.$.actualMinutes': minutes }, $set: { updatedAt: at } },
        { session },
      );
  }
  find(
    sessionId: string,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    return this.model
      .findOne(researchActivityFilter(research, { sessionId }), {
        _id: 0,
        __v: 0,
        workspaceId: 0,
        userId: 0,
      })
      .session(session)
      .lean()
      .exec();
  }
  async insert(
    fields: object,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);
    requireResearchTransaction(session);

    const [record] = await this.model.create([researchActivityFields(research, fields)], {
      session,
    });
    const { _id, __v, ...saved } = record.toObject();
    return researchPublicRecord(saved);
  }
  async history(
    page: number,
    limit: number,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
    filters: FocusHistoryQuery = {},
  ) {
    requireResearchScope(research);
    const criteria: Record<string, unknown> = { endedAt: { $ne: null }, kind: { $ne: 'break' } };
    if (filters.status === 'saved') Object.assign(criteria, { appliedAt: null, discardedAt: null });
    if (filters.status === 'applied')
      Object.assign(criteria, { appliedAt: { $ne: null }, discardedAt: null });
    if (filters.status === 'discarded') criteria.discardedAt = { $ne: null };
    if (filters.source === 'independent') criteria.taskRef = null;
    if (filters.source === 'linked') criteria.taskRef = { $ne: null };
    const search = filters.search?.trim();
    if (search) criteria.taskTitle = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const filter = researchActivityFilter(research, criteria);
    const total = await this.model.countDocuments(filter).session(session);
    const currentPage = Math.max(1, Math.min(page, Math.max(1, Math.ceil(total / limit))));
    return {
      items: await this.model
        .find(filter, { _id: 0, __v: 0, workspaceId: 0, userId: 0 })
        .sort({ endedAt: -1, sessionId: 1 })
        .skip((currentPage - 1) * limit)
        .limit(limit)
        .session(session)
        .lean(),
      total,
      page: currentPage,
      limit,
    };
  }
  apply(
    sessionId: string,
    minutes: number,
    at: Date,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);
    requireResearchTransaction(session);

    return this.model
      .findOneAndUpdate(
        researchActivityFilter(research, { sessionId, appliedAt: null }),
        { $set: { appliedAt: at, appliedMinutes: minutes } },
        { new: true, session, projection: { _id: 0, __v: 0, workspaceId: 0, userId: 0 } },
      )
      .lean()
      .exec();
  }
  async task(
    taskRef: string,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    const [weekId, id] = taskRef.split(':');
    const plan = await this.connection
      .collection<WeeklyPlanRecord>('weekly_plans')
      .findOne(researchFilter(research, { weekId, 'tasks.id': id }), { session });
    return plan?.tasks.find((task) => task.id === id);
  }
  applied(
    weekId: string,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    return this.model
      .aggregate<{ _id: string; minutes: number }>([
        { $match: researchActivityFilter(research) },
        { $match: { taskRef: { $regex: '^' + weekId + ':' }, appliedAt: { $ne: null } } },
        { $group: { _id: '$taskRef', minutes: { $sum: '$appliedMinutes' } } },
      ])
      .session(session)
      .exec();
  }
  async summary(
    timezone: string,
    today: string,
    startDate: string,
    endDate: string,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    // Global totals are aggregated in MongoDB. Calendar classification stays in
    // Node: its IANA data can differ from the database server's timezone tables.
    const [totals] = await this.model
      .aggregate<{ seconds: number; count: number; countdowns: number }>([
        { $match: researchActivityFilter(research) },
        { $match: { endedAt: { $ne: null }, kind: { $ne: 'break' } } },
        {
          $group: {
            _id: null,
            seconds: { $sum: '$focusedSeconds' },
            count: { $sum: 1 },
            countdowns: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $eq: ['$mode', FocusMode.Countdown] },
                      { $eq: ['$completionType', FocusCompletion.TargetReached] },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
          },
        },
      ])
      .session(session)
      .exec();
    // Two days of padding cover all IANA offsets and skipped/repeated local dates.
    // Exact local-date predicates below remove the padding; no Mongo timezone conversion.
    const rows = await this.model
      .find(
        researchActivityFilter(research, {
          kind: { $ne: 'break' },
          endedAt: {
            $gte: new Date(Date.parse(startDate + 'T00:00:00Z') - 2 * 86400000),
            $lt: new Date(Date.parse(endDate + 'T00:00:00Z') + 3 * 86400000),
          },
        }),
        { _id: 0, endedAt: 1, focusedSeconds: 1 },
      )
      .session(session)
      .lean()
      .exec();
    let todaySeconds = 0,
      weekSeconds = 0;
    for (const row of rows) {
      if (!row.endedAt) continue;
      const date = localDateAt(row.endedAt, timezone);
      if (date === today) todaySeconds += row.focusedSeconds;
      if (date >= startDate && date <= endDate) weekSeconds += row.focusedSeconds;
    }
    return {
      todayMinutes: Math.floor(todaySeconds / 60),
      weekMinutes: Math.floor(weekSeconds / 60),
      overallMinutes: Math.floor((totals?.seconds ?? 0) / 60),
      sessionCount: totals?.count ?? 0,
      completedCountdowns: totals?.countdowns ?? 0,
    };
  }
}
