import { ResearchWriteService } from '../../../../database/research-write.service';

import {
  missingResearchScope,
  requireResearchScope,
  researchFilter,
  researchActivityFilter,
  researchActivityFields,
  requireResearchTransaction,
} from '../../../../database/research-scope';
import type { ResearchContext } from '../../../../database/research-scope';

import { Injectable } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model } from 'mongoose';
import { ACHIEVEMENT_MODEL } from '../models/achievement.model';
import { AchievementRecord } from '../interfaces/achievement.interface';
import { ACHIEVEMENT_DEFINITIONS } from '../../business/services/achievement-definitions';
@Injectable()
export class AchievementsRepository {
  constructor(
    @InjectModel(ACHIEVEMENT_MODEL) private readonly model: Model<AchievementRecord>,
    @InjectConnection() private readonly connection: Connection,
    private readonly writes: ResearchWriteService,
  ) {}

  initialize(at: Date, session: ClientSession, research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);
    requireResearchTransaction(session);
    return this.model.bulkWrite(
      ACHIEVEMENT_DEFINITIONS.map((definition) => ({
        updateOne: {
          filter: researchActivityFilter(research, { code: definition.code }),
          update: {
            $setOnInsert: researchActivityFields(research, {
              ...definition,
              unlockedAt: null,
              createdAt: at,
              updatedAt: at,
            }),
          },
          upsert: true,
          timestamps: false,
        },
      })),
      { session },
    );
  }

  async evidence(session: ClientSession, research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);

    const options = { session, projection: { _id: 1 } };
    const plan = !!(await this.connection
      .collection('weekly_plans')
      .findOne(researchFilter(research, {}), options));
    const goal = !!(await this.connection.collection('goals').findOne(
      researchFilter(research, {
        firstCompletedAt: { $type: 'date' },
        legacyValidationOnly: { $ne: true },
      }),
      options,
    ));
    const checkpoint = !!(await this.connection.collection('roadmap_levels').findOne(
      researchFilter(research, {
        levelNumber: { $gt: 0 },
        checkpoints: { $elemMatch: { firstValidatedAt: { $type: 'date' } } },
      }),
      options,
    ));
    const level = !!(await this.connection
      .collection('roadmap_levels')
      .findOne(
        researchFilter(research, { levelNumber: { $gt: 0 }, status: 'completed' }),
        options,
      ));
    const distinct = await this.connection
      .collection('daily_activity')
      .aggregate<{ count: number }>(
        [
          { $match: researchActivityFilter(research) },
          { $unwind: '$events' },
          { $match: { 'events.sourceId': { $type: 'string' } } },
          { $group: { _id: '$events.sourceId' } },
          { $limit: 10 },
          { $count: 'count' },
        ],
        { session },
      )
      .toArray();
    return { plan, goal, checkpoint, level, distinctTasks: distinct[0]?.count ?? 0 };
  }
  async unlock(
    codes: string[],
    at: Date,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);
    requireResearchTransaction(session);

    const current = await this.model
      .find(researchActivityFilter(research, { code: { $in: codes } }))
      .session(session)
      .lean();
    const operations = codes
      .filter((code) => !current.some((row) => row.code === code && row.unlockedAt))
      .map((code) => ({
        updateOne: {
          filter: researchActivityFilter(research, { code }),
          update: {
            $set: { unlockedAt: at, updatedAt: at },
            $setOnInsert: researchActivityFields(research, {
              ...ACHIEVEMENT_DEFINITIONS.find((d) => d.code === code)!,
              createdAt: at,
            }),
          },
          upsert: true,
          timestamps: false,
        },
      }));
    return operations.length ? this.model.bulkWrite(operations, { session }) : { modifiedCount: 0 };
  }
  list(session: ClientSession, research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);

    return this.model
      .find(researchActivityFilter(research, {}), { _id: 0, __v: 0, userId: 0, workspaceId: 0 })
      .sort({ createdAt: 1, code: 1 })
      .session(session)
      .lean()
      .exec();
  }
}
