import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection } from 'mongoose';
import type { ClientSession } from 'mongoose';
import type { ResearchContext } from '../../../../database/research-scope';
import {
  missingResearchScope,
  researchFilter,
  requireResearchTransaction,
} from '../../../../database/research-scope';
import type { ResearchInitializationState } from '../interfaces/research-initialization.interface';

@Injectable()
export class ResearchInitializationRepository {
  constructor(@InjectConnection() private readonly connection: Connection) {}
  async read(session: ClientSession, context: ResearchContext = missingResearchScope()) {
    const row = await this.connection
      .collection<{ journeyInitialization?: ResearchInitializationState }>('_application_control')
      .findOne(researchFilter(context), { session, projection: { journeyInitialization: 1 } });
    return row?.journeyInitialization ?? null;
  }
  mark(
    at: Date,
    source: ResearchInitializationState['source'],
    session: ClientSession,
    context: ResearchContext = missingResearchScope(),
  ) {
    requireResearchTransaction(session);
    return this.connection.collection('_application_control').updateOne(
      researchFilter(context),
      {
        $set: { journeyInitialization: { templateVersion: 1, source, initializedAt: at } },
      },
      { session },
    );
  }
}
