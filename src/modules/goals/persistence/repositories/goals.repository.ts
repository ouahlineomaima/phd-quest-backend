import { requireResearchTransaction } from '../../../../database/research-scope';
import {
  missingResearchScope,
  requireResearchScope,
  researchFilter,
  researchFields,
  researchChanges,
} from '../../../../database/research-scope';
import type { ResearchContext } from '../../../../database/research-scope';
import { GoalStatus } from '../enums/goal.enums';
import { Injectable } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import { GOAL_MODEL } from '../models/goal.model';
import { GoalRecord, LinkedTaskState } from '../interfaces/goal.interface';
@Injectable()
export class GoalsRepository {
  constructor(
    @InjectModel(GOAL_MODEL) private readonly model: Model<GoalRecord>,
    @InjectConnection() private readonly connection: Connection,
  ) {}

  async list(
    filter: { type?: string; status?: string; scope?: string; weekId?: string; month?: string },
    session?: ClientSession,
    limit = 0,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    const { scope, ...rest } = filter;
    const query: Record<string, unknown> = Object.fromEntries(
      Object.entries(rest).filter(([, value]) => value !== undefined),
    );
    if (scope === 'research') query.$or = [{ scope: 'research' }, { scope: { $exists: false } }];
    else if (scope) query.scope = scope;
    const records = await this.model
      .find(researchFilter(research, query))
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit)
      .session(session ?? null)
      .lean();
    return records.map((record) => this.response(record));
  }
  async byIds(
    ids: string[],
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    const rows = await this.model
      .find(researchFilter(research, { _id: { $in: ids } }))
      .session(session)
      .lean();
    return rows.map((row) => this.response(row));
  }
  async taskStates(
    sources: string[],
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ): Promise<LinkedTaskState[]> {
    requireResearchScope(research);

    if (!sources.length) return [];
    const weeks = [...new Set(sources.map((source) => source.split(':')[0]))];
    return this.connection
      .collection('weekly_plans')
      .aggregate<LinkedTaskState>(
        [
          { $match: researchFilter(research) },
          { $match: { weekId: { $in: weeks } } },
          { $unwind: '$tasks' },
          {
            $project: {
              _id: 0,
              sourceId: { $concat: ['$weekId', ':', '$tasks.id'] },
              weekId: 1,
              taskId: '$tasks.id',
              title: '$tasks.title',
              date: '$tasks.date',
              status: '$tasks.status',
            },
          },
          { $match: { sourceId: { $in: sources } } },
        ],
        { session },
      )
      .toArray();
  }
  activeCount(session: ClientSession, research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);

    return this.model
      .countDocuments(researchFilter(research, { status: GoalStatus.Active }))
      .session(session);
  }
  async saveProjection(
    record: GoalRecord,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);
    requireResearchTransaction(session);

    const document = new this.model(researchFields(research, record));
    const invalid = document.validateSync();
    if (invalid) throw invalid;
    await this.model.collection.replaceOne(
      researchFilter(research, { _id: record._id }),
      document.toObject(),
      {
        upsert: true,
        session,
      },
    );
  }
  find(id: string, session: ClientSession, research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);

    return this.model
      .findOne(researchFilter(research, { _id: id }))
      .session(session)
      .lean()
      .exec();
  }
  async insert(
    input: Record<string, unknown>,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);
    requireResearchTransaction(session);

    const [record] = await this.model.create([researchFields(research, input)], { session });
    return this.response(record.toObject());
  }
  async update(
    id: string,
    fields: Record<string, unknown>,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);
    requireResearchTransaction(session);

    const record = await this.model
      .findOneAndUpdate(
        researchFilter(research, { _id: id }),
        { $set: researchChanges(fields) },
        { session, new: true, runValidators: true },
      )
      .lean();
    return this.response(record!);
  }
  weekExists(
    weekId: string,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    return this.connection
      .collection('weekly_plans')
      .findOne(researchFilter(research, { weekId }), { session, projection: { _id: 1 } });
  }
  levelExists(
    levelNumber: number,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    return this.connection
      .collection('roadmap_levels')
      .findOne(researchFilter(research, { levelNumber }), { session, projection: { _id: 1 } });
  }
  levelById(id: string, session: ClientSession, research: ResearchContext) {
    return this.connection
      .collection('roadmap_levels')
      .findOne(researchFilter(research, { _id: new Types.ObjectId(id) }), {
        session,
        projection: { _id: 1, levelNumber: 1 },
      });
  }
  response(record: GoalRecord) {
    const {
      _id,
      __v,
      workspaceId: _workspaceId,
      ...fields
    } = record as GoalRecord & { __v?: number };
    return { id: _id.toString(), ...fields };
  }
}
