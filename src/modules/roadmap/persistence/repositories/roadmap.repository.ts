import { requireResearchTransaction } from '../../../../database/research-scope';

import {
  missingResearchScope,
  requireResearchScope,
  researchFilter,
  researchFields,
  researchChanges,
} from '../../../../database/research-scope';
import type { ResearchContext } from '../../../../database/research-scope';

import { applicationRevision } from '../../../../database/application-write';
import { Injectable } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model } from 'mongoose';
import { ROADMAP_MODEL } from '../models/roadmap.model';
import { RoadmapLevel } from '../interfaces/roadmap.interface';
import type { importedLevels } from '../../business/services/roadmap-import-validation';

@Injectable()
export class RoadmapRepository {
  constructor(
    @InjectModel(ROADMAP_MODEL) private readonly model: Model<RoadmapLevel>,
    @InjectConnection() private readonly connection: Connection,
  ) {}

  revision(session: ClientSession, research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);

    return applicationRevision(this.connection, session, research);
  }
  async replace(
    levels: ReturnType<typeof importedLevels>,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);
    requireResearchTransaction(session);

    await this.model.deleteMany(researchFilter(research, {}), { session });
    await this.model.insertMany(
      levels.map((row) => researchFields(research, row)),
      { session },
    );
  }
  list(session?: ClientSession, research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);

    return this.model
      .find(researchFilter(research, {}), { _id: 0, __v: 0, workspaceId: 0 })
      .sort({ levelNumber: 1 })
      .session(session ?? null)
      .lean()
      .exec();
  }
  find(
    levelNumber: number,
    session?: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    return this.model
      .findOne(researchFilter(research, { levelNumber }), { _id: 0, __v: 0, workspaceId: 0 })
      .session(session ?? null)
      .lean()
      .exec();
  }
  update(
    levelNumber: number,
    fields: Record<string, unknown>,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);
    requireResearchTransaction(session);

    return this.model
      .findOneAndUpdate(
        researchFilter(research, { levelNumber }),
        { $set: researchChanges(fields) },
        { session, new: true, runValidators: true, projection: { _id: 0, __v: 0, workspaceId: 0 } },
      )
      .lean()
      .exec();
  }
}
