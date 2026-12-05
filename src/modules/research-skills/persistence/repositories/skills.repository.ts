import { requireResearchTransaction } from '../../../../database/research-scope';
import {
  missingResearchScope,
  requireResearchScope,
  researchFilter,
  researchFields,
  researchChanges,
} from '../../../../database/research-scope';
import type { ResearchContext } from '../../../../database/research-scope';
import { TaskStatus } from '../../../weekly-plans/persistence/enums/task.enums';
import { GoalStatus } from '../../../goals/persistence/enums/goal.enums';
import { Injectable, ConflictException } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import {
  SKILL_CATEGORY_MODEL,
  RESEARCH_SKILL_MODEL,
  SKILL_TREE_STATE_MODEL,
} from '../models/research-skill.model';
import {
  CategoryRecord,
  SkillRecord,
  StateRecord,
  ProficiencyChange,
  Association,
} from '../interfaces/skill.interface';
import { SkillSourceType, SkillLevel } from '../enums/skill.enums';
import { GoalRecord } from '../../../goals/persistence/interfaces/goal.interface';
import { RoadmapLevel } from '../../../roadmap/persistence/interfaces/roadmap.interface';
import { captureCheckpointIdentity } from '../../../roadmap/persistence/repositories/checkpoint-references';
import { editFilter, editUpdate } from '../../../../database/edit-version';
export type CategoryChanges = Partial<
  Omit<CategoryRecord, '_id' | 'editVersion' | 'createdAt' | 'updatedAt'>
>;
export type SkillChanges = Partial<
  Omit<SkillRecord, '_id' | 'editVersion' | 'createdAt' | 'updatedAt' | 'proficiencyHistory'>
>;
export interface ActivitySource {
  title: string;
  completed: boolean;
}
function updated<T>(row: T | null): T {
  if (!row)
    throw new ConflictException({
      code: 'STALE_RECORD',
      message: 'The record changed. Reload before saving.',
    });
  return row;
}
@Injectable()
export class SkillsRepository {
  constructor(
    @InjectModel(SKILL_CATEGORY_MODEL) private readonly categories: Model<CategoryRecord>,
    @InjectModel(RESEARCH_SKILL_MODEL) private readonly skills: Model<SkillRecord>,
    @InjectModel(SKILL_TREE_STATE_MODEL) private readonly state: Model<StateRecord>,
    @InjectConnection() private readonly connection: Connection,
  ) {}

  initialization(
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ): Promise<StateRecord | null> {
    requireResearchScope(research);

    return this.state.findOne(researchFilter(research, {})).session(session).lean().exec();
  }
  async markInitialized(
    at: Date,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ): Promise<void> {
    requireResearchScope(research);
    requireResearchTransaction(session);

    if (!(await this.initialization(session, research)))
      await this.state.create(
        [
          researchFields(research, {
            initializedAt: at,
            createdAt: at,
            updatedAt: at,
          }),
        ],
        { session },
      );
  }
  async hasRecords(
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ): Promise<boolean> {
    requireResearchScope(research);

    return (
      !!(await this.categories.exists(researchFilter(research, {})).session(session)) ||
      !!(await this.skills.exists(researchFilter(research, {})).session(session))
    );
  }
  listCategories(
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ): Promise<CategoryRecord[]> {
    requireResearchScope(research);

    return this.categories
      .find(researchFilter(research))
      .sort({ sortOrder: 1, _id: 1 })
      .session(session)
      .lean()
      .exec();
  }
  listSkills(
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ): Promise<SkillRecord[]> {
    requireResearchScope(research);

    return this.skills
      .find(researchFilter(research))
      .sort({ sortOrder: 1, _id: 1 })
      .session(session)
      .lean()
      .exec();
  }
  category(
    id: string,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ): Promise<CategoryRecord | null> {
    requireResearchScope(research);

    return this.categories
      .findOne(researchFilter(research, { _id: id }))
      .session(session)
      .lean()
      .exec();
  }
  skill(
    id: string,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ): Promise<SkillRecord | null> {
    requireResearchScope(research);

    return this.skills
      .findOne(researchFilter(research, { _id: id }))
      .session(session)
      .lean()
      .exec();
  }
  categoriesByIds(
    ids: string[],
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ): Promise<CategoryRecord[]> {
    requireResearchScope(research);

    return this.categories
      .find(
        researchFilter(research, { _id: { $in: ids.filter((id) => Types.ObjectId.isValid(id)) } }),
      )
      .session(session)
      .lean()
      .exec();
  }
  prerequisites(
    ids: string[],
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ): Promise<Pick<SkillRecord, '_id' | 'name' | 'proficiency' | 'archivedAt'>[]> {
    requireResearchScope(research);

    return this.skills
      .find(
        researchFilter(research, { _id: { $in: ids.filter((id) => Types.ObjectId.isValid(id)) } }),
        { name: 1, proficiency: 1, archivedAt: 1 },
      )
      .session(session)
      .lean()
      .exec();
  }
  async summary(session: ClientSession, research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);

    const [result] = await this.skills
      .aggregate<{
        counts: { totalActive: number; inDevelopment: number; advanced: number }[];
        recentlyImproved: { id: string; name: string; proficiency: SkillLevel; at: Date }[];
      }>([
        { $match: researchFilter(research) },
        { $match: { archivedAt: null } },
        {
          $project: {
            name: 1,
            proficiency: 1,
            sortOrder: 1,
            categoryObjectId: {
              $convert: { input: '$categoryId', to: 'objectId', onError: null, onNull: null },
            },
            lastImprovement: {
              $arrayElemAt: [
                {
                  $filter: {
                    input: '$proficiencyHistory',
                    as: 'h',
                    cond: { $gt: ['$$h.toLevel', '$$h.fromLevel'] },
                  },
                },
                -1,
              ],
            },
          },
        },
        {
          $lookup: {
            from: 'skill_categories',
            localField: 'categoryObjectId',
            foreignField: '_id',
            pipeline: [{ $match: researchFilter(research) }, { $project: { archivedAt: 1 } }],
            as: 'category',
          },
        },
        { $unwind: '$category' },
        { $match: { 'category.archivedAt': null } },
        {
          $facet: {
            counts: [
              {
                $group: {
                  _id: null,
                  totalActive: { $sum: 1 },
                  inDevelopment: {
                    $sum: {
                      $cond: [
                        {
                          $and: [
                            { $gte: ['$proficiency', SkillLevel.Beginner] },
                            { $lt: ['$proficiency', SkillLevel.Advanced] },
                          ],
                        },
                        1,
                        0,
                      ],
                    },
                  },
                  advanced: {
                    $sum: { $cond: [{ $eq: ['$proficiency', SkillLevel.Advanced] }, 1, 0] },
                  },
                },
              },
            ],
            recentlyImproved: [
              { $match: { lastImprovement: { $exists: true } } },
              { $sort: { 'lastImprovement.changedAt': -1, sortOrder: 1, _id: 1 } },
              { $limit: 5 },
              {
                $project: {
                  _id: 0,
                  id: { $toString: '$_id' },
                  name: 1,
                  proficiency: '$lastImprovement.toLevel',
                  at: '$lastImprovement.changedAt',
                },
              },
            ],
          },
        },
      ])
      .session(session)
      .exec();
    const counts = result?.counts[0];
    return {
      totalActive: counts?.totalActive ?? 0,
      inDevelopment: counts?.inDevelopment ?? 0,
      advanced: counts?.advanced ?? 0,
      recentlyImproved: result?.recentlyImproved ?? [],
    };
  }
  async createCategory(
    input: CategoryChanges,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ): Promise<CategoryRecord> {
    requireResearchScope(research);
    requireResearchTransaction(session);

    const [row] = await this.categories.create([researchFields(research, input)], { session });
    return row.toObject();
  }
  async createSkill(
    input: SkillChanges & { _id?: Types.ObjectId },
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ): Promise<SkillRecord> {
    requireResearchScope(research);
    requireResearchTransaction(session);

    const [row] = await this.skills.create([researchFields(research, input)], { session });
    return row.toObject();
  }
  async updateCategory(
    old: CategoryRecord,
    fields: CategoryChanges,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ): Promise<CategoryRecord> {
    requireResearchScope(research);
    requireResearchTransaction(session);

    return updated(
      await this.categories
        .findOneAndUpdate(
          researchFilter(research, editFilter(old)),
          editUpdate({ $set: researchChanges(fields) }),
          {
            session,
            new: true,
            runValidators: true,
          },
        )
        .lean(),
    );
  }
  async updateSkill(
    old: SkillRecord,
    fields: SkillChanges,
    session: ClientSession,
    history?: ProficiencyChange,
    research: ResearchContext = missingResearchScope(),
  ): Promise<SkillRecord> {
    requireResearchScope(research);
    requireResearchTransaction(session);

    return updated(
      await this.skills
        .findOneAndUpdate(
          researchFilter(research, editFilter(old)),
          editUpdate({
            $set: researchChanges(fields),
            ...(history ? { $push: { proficiencyHistory: history } } : {}),
          }),
          { session, new: true, runValidators: true },
        )
        .lean(),
    );
  }
  checkpointIdentity(
    sourceId: string,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ): Promise<string> {
    requireResearchScope(research);

    const [number, id] = sourceId.split(':');
    return captureCheckpointIdentity(this.connection, Number(number), id, session, research);
  }
  async sources(
    session: ClientSession,
    links: Association[],
    research: ResearchContext = missingResearchScope(),
  ): Promise<Map<string, ActivitySource>> {
    requireResearchScope(research);

    const taskIds = [
      ...new Set(
        links.filter((a) => a.sourceType === SkillSourceType.WeeklyTask).map((a) => a.sourceId),
      ),
    ];
    const goalIds = [
      ...new Set(
        links
          .filter(
            (a) =>
              a.sourceType === SkillSourceType.ResearchGoal && Types.ObjectId.isValid(a.sourceId),
          )
          .map((a) => a.sourceId),
      ),
    ];
    const refs = links.filter(
      (a) => a.sourceType === SkillSourceType.RoadmapCheckpoint && a.checkpointIdentity,
    );
    const tasks = taskIds.length
      ? await this.connection
          .collection('weekly_plans')
          .aggregate<{ sourceId: string; title: string; completed: boolean }>(
            [
              { $match: researchFilter(research) },
              { $match: { weekId: { $in: [...new Set(taskIds.map((id) => id.split(':')[0]))] } } },
              {
                $project: {
                  weekId: 1,
                  tasks: {
                    $filter: {
                      input: '$tasks',
                      as: 'task',
                      cond: { $in: [{ $concat: ['$weekId', ':', '$$task.id'] }, taskIds] },
                    },
                  },
                },
              },
              { $unwind: '$tasks' },
              {
                $project: {
                  _id: 0,
                  sourceId: { $concat: ['$weekId', ':', '$tasks.id'] },
                  title: '$tasks.title',
                  completed: { $eq: ['$tasks.status', TaskStatus.Completed] },
                },
              },
            ],
            { session },
          )
          .toArray()
      : [];
    const goals = goalIds.length
      ? await this.connection
          .collection<GoalRecord>('goals')
          .find(
            researchFilter(research, { _id: { $in: goalIds.map((id) => new Types.ObjectId(id)) } }),
            { session, projection: { title: 1, status: 1, completedAt: 1 } },
          )
          .toArray()
      : [];
    const levels = refs.length
      ? await this.connection
          .collection<RoadmapLevel>('roadmap_levels')
          .find(
            researchFilter(research, {
              levelNumber: {
                $in: [...new Set(refs.map((ref) => Number(ref.sourceId.split(':')[0])))],
              },
            }),
            {
              session,
              projection: {
                levelNumber: 1,
                checkpoints: {
                  $filter: {
                    input: '$checkpoints',
                    as: 'c',
                    cond: {
                      $or: refs.map((ref) => ({
                        $and: [
                          { $eq: ['$$c.id', ref.sourceId.split(':')[1]] },
                          { $eq: ['$$c.checkpointIdentity', ref.checkpointIdentity] },
                        ],
                      })),
                    },
                  },
                },
              },
            },
          )
          .toArray()
      : [];
    return new Map<string, ActivitySource>([
      ...tasks.map(
        (t) =>
          [
            SkillSourceType.WeeklyTask + ':' + t.sourceId,
            { title: t.title, completed: t.completed },
          ] as const,
      ),
      ...goals.map(
        (g) =>
          [
            SkillSourceType.ResearchGoal + ':' + g._id.toString(),
            {
              title: g.title,
              completed:
                g.status === GoalStatus.Completed ||
                (g.status === GoalStatus.Archived && !!g.completedAt),
            },
          ] as const,
      ),
      ...levels.flatMap((l) =>
        l.checkpoints
          .filter(
            (c) =>
              !!c.checkpointIdentity &&
              refs.some(
                (ref) =>
                  ref.sourceId === l.levelNumber + ':' + c.id &&
                  ref.checkpointIdentity === c.checkpointIdentity &&
                  (!ref.levelId || ref.levelId === l._id.toString()),
              ),
          )
          .map(
            (c) =>
              [
                SkillSourceType.RoadmapCheckpoint +
                  ':' +
                  l.levelNumber +
                  ':' +
                  c.id +
                  ':' +
                  c.checkpointIdentity,
                { title: c.title, completed: c.completed === true },
              ] as const,
          ),
      ),
    ]);
  }
}
