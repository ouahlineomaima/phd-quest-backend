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
import { XP_TRANSACTION_MODEL } from '../models/xp-transaction.model';
import { XpTransaction } from '../interfaces/xp-transaction.interface';
import { XpSource } from '../enums/xp-source.enum';
@Injectable()
export class GamificationRepository {
  constructor(
    @InjectModel(XP_TRANSACTION_MODEL) private readonly ledger: Model<XpTransaction>,
    @InjectConnection() private readonly connection: Connection,
  ) {}

  async award(
    transaction: XpTransaction,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);
    requireResearchTransaction(session);

    if (
      await this.ledger
        .exists(
          researchActivityFilter(research, {
            sourceType: transaction.sourceType,
            sourceId: transaction.sourceId,
          }),
        )
        .session(session)
    )
      return 0;
    await this.ledger.create([researchActivityFields(research, transaction)], { session });
    return transaction.amount;
  }
  async total(
    session: ClientSession,
    weekId?: string,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    const rows = await this.ledger
      .aggregate<{ total: number }>([
        { $match: researchActivityFilter(research) },
        {
          $match: {
            sourceType: XpSource.TaskCompletion,
            ...(weekId ? { 'metadata.weekId': weekId } : {}),
          },
        },
        { $group: { _id: null, total: { $sum: '$amount' } } },
      ])
      .session(session)
      .exec();
    return rows[0]?.total ?? 0;
  }
  async completedCount(session: ClientSession, research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);

    const rows = await this.connection
      .collection('weekly_plans')
      .aggregate<{ total: number }>(
        [
          { $match: researchFilter(research) },
          {
            $project: {
              count: {
                $size: {
                  $filter: {
                    input: '$tasks',
                    as: 'task',
                    cond: { $eq: ['$$task.status', 'completed'] },
                  },
                },
              },
            },
          },
          { $group: { _id: null, total: { $sum: '$count' } } },
        ],
        { session },
      )
      .toArray();
    return rows[0]?.total ?? 0;
  }
}
