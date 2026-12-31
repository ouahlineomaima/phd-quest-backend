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
import { ConflictException, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { initialRoadmap } from '../../business/services/roadmap-seed';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import type { RoadmapState } from '../interfaces/roadmap-state.interface';
import {
  legacyTopology,
  attachTopology,
  validateTopology,
} from '../../business/services/flexible-roadmap';
import { ROADMAP_MODEL } from '../models/roadmap.model';
import { RoadmapLevel } from '../interfaces/roadmap.interface';
import { defaultIslandStyle } from '../../business/services/island-style';
import type { importedLevels } from '../../business/services/roadmap-import-validation';
import type { RoadmapImportPlan } from '../../business/services/roadmap-import-v2';

@Injectable()
export class RoadmapRepository {
  constructor(
    @InjectModel(ROADMAP_MODEL) private readonly model: Model<RoadmapLevel>,
    @InjectConnection() private readonly connection: Connection,
  ) {}

  async initialize(
    at: Date,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);
    requireResearchTransaction(session);
    const existing = await this.list(session, research);
    if (existing.length) {
      const state = await this.state(session, research);
      if (!state)
        throw new ConflictException(
          'Existing legacy research requires an explicit roadmap migration preview. Initialization cannot repair or reset its progression.',
        );
      validateTopology(existing, state);
      return;
    }
    const templates = initialRoadmap();
    if (templates.length)
      await this.model.insertMany(
        templates.map((row) =>
          researchFields(research, {
            ...row,
            createdAt: at,
            updatedAt: at,
            checkpoints: row.checkpoints.map((checkpoint) => ({
              ...checkpoint,
              checkpointIdentity: randomUUID(),
            })),
          }),
        ),
        { session },
      );
    if (!existing.length) {
      const rows = await this.list(session, research),
        state = legacyTopology(rows);
      for (const row of attachTopology(rows, state))
        await this.model.collection.updateOne(
          researchFilter(research, { levelNumber: row.levelNumber }),
          { $set: { phase: row.phase, yearId: row.yearId, order: row.order } },
          { session },
        );
      await this.setState(state, session, research);
    }
  }

  revision(session: ClientSession, research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);

    return applicationRevision(this.connection, session, research);
  }
  async replace(
    levels: ReturnType<typeof importedLevels>,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
    plan?: RoadmapImportPlan,
  ) {
    requireResearchScope(research);
    requireResearchTransaction(session);

    const previous = await this.state(session, research);
    const years =
      plan?.schemaVersion === 2
        ? plan.years!.map((year, index) => ({
            id: randomUUID(),
            title: year.title,
            islandStyle: year.islandStyle ?? defaultIslandStyle(year.id),
            order: index + 1,
          }))
        : legacyTopology(levels as RoadmapLevel[]).years;
    let alias = Math.max(
      previous?.nextLevelNumber ?? 1,
      ...(await this.list(session, research)).map((level) => level.levelNumber + 1),
    );
    const positions = new Map<string, number>();
    const replacements = levels.map((level, index) => {
      const preparation = index === 0;
      const year = preparation
        ? undefined
        : plan?.schemaVersion === 2
          ? years[plan.years!.findIndex((year) => year.id === plan.levels[index].yearId)]
          : years[Math.floor((index - 1) / 4)];
      const order = year ? (positions.get(year.id) ?? 0) + 1 : 0;
      if (year) positions.set(year.id, order);
      return {
        ...level,
        ...(level.targetDate ? { targetDateChangedAt: this.connection.base.now() } : {}),
        levelNumber: preparation ? 0 : alias++,
        phase: preparation ? ('preparation' as const) : ('research' as const),
        yearId: year?.id ?? null,
        year: year?.order ?? null,
        order,
      };
    });
    await this.model.deleteMany(researchFilter(research, {}), { session });
    await this.model.insertMany(
      replacements.map((row) => researchFields(research, row)),
      { session },
    );
    await this.setState(
      {
        modelVersion: 2,
        years,
        nextLevelNumber: alias,
        defenseTargetDate:
          plan?.defenseTargetDate !== undefined
            ? plan.defenseTargetDate
            : (previous?.defenseTargetDate ?? null),
        ...(plan?.defenseTargetDate !== undefined &&
        plan.defenseTargetDate !== (previous?.defenseTargetDate ?? null)
          ? { defenseTargetChangedAt: this.connection.base.now().toISOString() }
          : previous?.defenseTargetChangedAt
            ? { defenseTargetChangedAt: previous.defenseTargetChangedAt }
            : {}),
      },
      session,
      research,
    );
  }
  async list(session?: ClientSession, research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);

    const rows = await this.model
      .find(researchFilter(research, {}), { __v: 0, workspaceId: 0 })
      .sort({ levelNumber: 1 })
      .session(session ?? null)
      .lean()
      .exec();
    return rows.map(({ _id, ...row }) => ({ ...row, id: _id.toString() }));
  }
  async find(
    levelNumber: number,
    session?: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    const row = await this.model
      .findOne(researchFilter(research, { levelNumber }), { __v: 0, workspaceId: 0 })
      .session(session ?? null)
      .lean()
      .exec();
    if (!row) return null;
    const { _id, ...fields } = row;
    return { ...fields, id: _id.toString() };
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
  async state(session: ClientSession, research: ResearchContext): Promise<RoadmapState | null> {
    requireResearchScope(research);
    return (await this.connection.collection('roadmap_state').findOne(researchFilter(research), {
      session,
      projection: { _id: 0, workspaceId: 0 },
    })) as RoadmapState | null;
  }
  setState(state: RoadmapState, session: ClientSession, research: ResearchContext) {
    requireResearchTransaction(session);
    requireResearchScope(research);
    return this.connection
      .collection('roadmap_state')
      .updateOne(
        researchFilter(research),
        { $set: state, $setOnInsert: { workspaceId: new Types.ObjectId(research.workspaceId) } },
        { session, upsert: true },
      );
  }
  async insert(fields: Partial<RoadmapLevel>, session: ClientSession, research: ResearchContext) {
    requireResearchTransaction(session);
    const [row] = await this.model.create([researchFields(research, fields)], { session });
    return row._id.toString();
  }
  delete(id: string, session: ClientSession, research: ResearchContext) {
    requireResearchTransaction(session);
    return this.model.deleteOne(researchFilter(research, { _id: new Types.ObjectId(id) }), {
      session,
    });
  }
  async legacyOnly(session: ClientSession, research: ResearchContext) {
    if (await this.state(session, research))
      throw new ConflictException({
        code: 'ROADMAP_VERSION_REQUIRED',
        message: 'Use the stable-ID roadmap editor and refresh its revision.',
      });
  }
}
