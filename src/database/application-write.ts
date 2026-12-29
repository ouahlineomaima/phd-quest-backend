import type { ClientSession, Connection } from 'mongoose';
import { mongo, Types } from 'mongoose';
import type { ResearchContext } from './research-scope';
import { missingResearchScope, requireResearchScope } from './research-scope';
import { ForbiddenException } from '@nestjs/common';
import { beginCommitScope, finishCommitScope } from './transaction-commit';
export async function applicationWrite<T>(
  connection: Connection,
  work: (session: ClientSession) => Promise<T>,
  options: mongo.TransactionOptions = {},
  research: ResearchContext = missingResearchScope(),
  authorize?: (session: ClientSession) => Promise<void>,
): Promise<T> {
  requireResearchScope(research);
  if (!authorize) throw new ForbiddenException('Transactional research authorization is required.');
  for (let attempt = 0; ; attempt++) {
    let transaction: ClientSession | undefined;
    try {
      const result = await connection.transaction(
        async (session) => {
          transaction = session;
          beginCommitScope(session);
          await authorize(session);
          await connection
            .collection<{ workspaceId: Types.ObjectId; revision: number }>('_application_control')
            .updateOne(
              { workspaceId: new Types.ObjectId(research.workspaceId) },
              { $inc: { revision: 1 } },
              { session, upsert: true },
            );
          return work(session);
        },
        { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, ...options },
      );
      if (transaction) finishCommitScope(transaction, true);
      return result;
    } catch (error) {
      if (transaction) finishCommitScope(transaction, false);
      if (
        attempt < 2 &&
        error instanceof mongo.MongoServerError &&
        error.code === 11000 &&
        error.keyPattern &&
        'workspaceId' in error.keyPattern
      )
        continue;
      throw error;
    }
  }
}
export async function applicationRevision(
  connection: Connection,
  session: ClientSession,
  research: ResearchContext = missingResearchScope(),
): Promise<number> {
  requireResearchScope(research);
  const row = await connection
    .collection<{ workspaceId: Types.ObjectId; revision: number }>('_application_control')
    .findOne({ workspaceId: new Types.ObjectId(research.workspaceId) }, { session });
  return row?.revision ?? 0;
}
