import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection, Types } from 'mongoose';
import type { ClientSession, mongo } from 'mongoose';
import {
  researchFields,
  researchFilter,
  researchChanges,
  requireResearchTransaction,
} from '../../../../database/research-scope';
import type { ResearchContext } from '../../../../database/research-scope';
import type {
  ResourceCategory,
  ResourceLink,
  ResourceRecord,
  ResourceTargetRef,
} from '../interfaces/resource.interface';
import type { ResourceQuery, ResourceActivitiesQuery } from '../../api/dtos/resource.dto';
import { resourceObjectId } from '../../business/services/resource-rules';
type Rows = {
  resource_categories: ResourceCategory;
  resources: ResourceRecord;
  resource_links: ResourceLink;
};
export type ResourceCollection = keyof Rows;
@Injectable()
export class ResourcesRepository {
  constructor(@InjectConnection() private readonly connection: Connection) {}
  async activities(
    query: ResourceActivitiesQuery,
    session: ClientSession,
    context: ResearchContext,
  ) {
    const task = query.targetType === 'task';
    const pattern = query.search?.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pipeline: mongo.Document[] = [{ $match: researchFilter(context, {}) }];
    if (task) pipeline.push({ $unwind: '$tasks' });
    if (pattern)
      pipeline.push({
        $match: { [task ? 'tasks.title' : 'title']: { $regex: pattern, $options: 'i' } },
      });
    pipeline.push(
      {
        $sort: task
          ? { startDate: -1, _id: -1, 'tasks.date': 1, 'tasks.id': 1 }
          : { updatedAt: -1, _id: -1 },
      },
      {
        $facet: {
          count: [{ $count: 'total' }],
          items: [
            { $skip: (query.page - 1) * query.pageSize },
            { $limit: query.pageSize },
            {
              $project: task
                ? {
                    _id: 0,
                    targetType: { $literal: 'task' },
                    targetRef: { $concat: ['$weekId', ':', '$tasks.id'] },
                    title: '$tasks.title',
                    status: '$tasks.status',
                    date: '$tasks.date',
                  }
                : {
                    _id: 0,
                    targetType: { $literal: 'goal' },
                    targetRef: { $toString: '$_id' },
                    title: 1,
                    status: 1,
                    date: { $ifNull: ['$targetDate', null] },
                  },
            },
          ],
        },
      },
    );
    const [result] = await this.connection
      .collection(task ? 'weekly_plans' : 'goals')
      .aggregate<{
        items: (ResourceTargetRef & { title: string; status: string; date: string | null })[];
        count: { total: number }[];
      }>(pipeline, { session })
      .toArray();
    return { items: result?.items ?? [], total: result?.count[0]?.total ?? 0 };
  }
  collection<K extends ResourceCollection>(name: K) {
    return this.connection.collection<Rows[K]>(name);
  }
  private filter<K extends ResourceCollection>(context: ResearchContext, query: mongo.Document) {
    // Driver mapped generic types cannot infer the common immutable owner field.
    return researchFilter(context, query) as mongo.Filter<Rows[K]>;
  }
  get<K extends ResourceCollection>(
    name: K,
    id: string,
    session: ClientSession,
    context: ResearchContext,
  ) {
    return this.one(name, { _id: resourceObjectId(id) }, session, context);
  }
  one<K extends ResourceCollection>(
    name: K,
    query: mongo.Document,
    session: ClientSession,
    context: ResearchContext,
  ) {
    return this.collection(name).findOne(this.filter<K>(context, query), { session });
  }
  count<K extends ResourceCollection>(
    name: K,
    query: mongo.Document,
    session: ClientSession,
    context: ResearchContext,
  ) {
    return this.collection(name).countDocuments(this.filter<K>(context, query), { session });
  }
  async page<K extends ResourceCollection>(
    name: K,
    query: mongo.Document,
    sort: mongo.Sort,
    page: number,
    pageSize: number,
    session: ClientSession,
    context: ResearchContext,
  ) {
    const total = await this.count(name, query, session, context);
    const rows = await this.collection(name)
      .find(this.filter<K>(context, query), { session })
      .sort(sort)
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .toArray();
    return { rows, total };
  }
  insert<K extends ResourceCollection>(
    name: K,
    row: Rows[K],
    session: ClientSession,
    context: ResearchContext,
  ) {
    requireResearchTransaction(session);
    return this.collection(name).insertOne(
      researchFields(context, row) as mongo.OptionalUnlessRequiredId<Rows[K]>,
      { session },
    );
  }
  update<K extends ResourceCollection>(
    name: K,
    id: string,
    fields: Partial<Rows[K]>,
    session: ClientSession,
    context: ResearchContext,
  ) {
    requireResearchTransaction(session);
    return this.collection(name).updateOne(
      this.filter<K>(context, { _id: resourceObjectId(id) }),
      { $set: researchChanges(fields) },
      { session },
    );
  }
  remove<K extends ResourceCollection>(
    name: K,
    query: mongo.Document,
    session: ClientSession,
    context: ResearchContext,
  ) {
    requireResearchTransaction(session);
    return this.collection(name).deleteMany(this.filter<K>(context, query), { session });
  }
  async targetExists(target: ResourceTargetRef, session: ClientSession, context: ResearchContext) {
    if (target.targetType === 'goal')
      return !!(await this.connection
        .collection('goals')
        .findOne(researchFilter(context, { _id: resourceObjectId(target.targetRef) }), {
          session,
          projection: { _id: 1 },
        }));
    const [weekId, taskId] = target.targetRef.split(':');
    return !!(await this.connection
      .collection('weekly_plans')
      .findOne(researchFilter(context, { weekId, 'tasks.id': taskId }), {
        session,
        projection: { _id: 1 },
      }));
  }
  async addLink(
    resourceId: string,
    target: ResourceTargetRef,
    now: Date,
    session: ClientSession,
    context: ResearchContext,
  ) {
    const existing = await this.one('resource_links', { resourceId, ...target }, session, context);
    if (existing) return existing;
    const row: ResourceLink = {
      _id: new Types.ObjectId(),
      workspaceId: new Types.ObjectId(context.workspaceId),
      resourceId,
      ...target,
      createdAt: now,
    };
    await this.insert('resource_links', row, session, context);
    return row;
  }
  existingLinks(
    pairs: { resourceId: string; target: ResourceTargetRef }[],
    session: ClientSession,
    context: ResearchContext,
  ) {
    if (!pairs.length) return Promise.resolve([] as ResourceLink[]);
    return this.collection('resource_links')
      .find(
        researchFilter(context, {
          $or: pairs.map((pair) => ({ resourceId: pair.resourceId, ...pair.target })),
        }),
        { session },
      )
      .limit(pairs.length)
      .toArray();
  }
  async addLinks(
    pairs: { resourceId: string; target: ResourceTargetRef }[],
    now: Date,
    session: ClientSession,
    context: ResearchContext,
  ) {
    requireResearchTransaction(session);
    if (!pairs.length) return;
    await this.collection('resource_links').bulkWrite(
      pairs.map(({ resourceId, target }) => ({
        updateOne: {
          filter: researchFilter(context, { resourceId, ...target }),
          update: {
            $setOnInsert: researchFields(context, {
              _id: new Types.ObjectId(),
              resourceId,
              ...target,
              createdAt: now,
            }),
          },
          upsert: true,
        },
      })),
      { session },
    );
  }
  async linkImpact(id: string, session: ClientSession, context: ResearchContext) {
    const tasks = await this.count(
      'resource_links',
      { resourceId: id, targetType: 'task' },
      session,
      context,
    );
    const goals = await this.count(
      'resource_links',
      { resourceId: id, targetType: 'goal' },
      session,
      context,
    );
    return { tasks, goals, total: tasks + goals };
  }
  async resourcesForIds(ids: string[], session: ClientSession, context: ResearchContext) {
    return this.collection('resources')
      .find(researchFilter(context, { _id: { $in: ids.map(resourceObjectId) } }), { session })
      .limit(ids.length || 1)
      .toArray();
  }
  async counts(ids: string[], session: ClientSession, context: ResearchContext) {
    if (!ids.length) return new Map<string, { tasks: number; goals: number; total: number }>();
    const rows = await this.collection('resource_links')
      .aggregate<{ _id: string; tasks: number; goals: number; total: number }>(
        [
          { $match: researchFilter(context, { resourceId: { $in: ids } }) },
          {
            $group: {
              _id: '$resourceId',
              tasks: { $sum: { $cond: [{ $eq: ['$targetType', 'task'] }, 1, 0] } },
              goals: { $sum: { $cond: [{ $eq: ['$targetType', 'goal'] }, 1, 0] } },
              total: { $sum: 1 },
            },
          },
        ],
        { session },
      )
      .toArray();
    return new Map(
      rows.map((row) => [row._id, { tasks: row.tasks, goals: row.goals, total: row.total }]),
    );
  }
  async targetLabels(links: ResourceLink[], session: ClientSession, context: ResearchContext) {
    const result = new Map<string, { title: string; status: string; date: string | null }>();
    const goalIds = links
      .filter((link) => link.targetType === 'goal')
      .map((link) => resourceObjectId(link.targetRef));
    const refs = links.filter((link) => link.targetType === 'task').map((link) => link.targetRef);
    if (goalIds.length) {
      const goals = await this.connection
        .collection<{ _id: Types.ObjectId; title: string; status: string }>('goals')
        .find(researchFilter(context, { _id: { $in: goalIds } }), {
          session,
          projection: { title: 1, status: 1 },
        })
        .limit(goalIds.length)
        .toArray();
      for (const goal of goals)
        result.set('goal:' + goal._id.toString(), {
          title: goal.title,
          status: goal.status,
          date: null,
        });
    }
    if (refs.length) {
      const plans = await this.connection
        .collection<{
          weekId: string;
          tasks: { id: string; title: string; status: string; date: string }[];
        }>('weekly_plans')
        .aggregate<{
          weekId: string;
          tasks: { id: string; title: string; status: string; date: string }[];
        }>(
          [
            {
              $match: researchFilter(context, {
                weekId: { $in: [...new Set(refs.map((ref) => ref.split(':')[0]))] },
              }),
            },
            {
              $project: {
                _id: 0,
                weekId: 1,
                tasks: {
                  $filter: {
                    input: '$tasks',
                    as: 'task',
                    cond: { $in: [{ $concat: ['$weekId', ':', '$$task.id'] }, refs] },
                  },
                },
              },
            },
          ],
          { session },
        )
        .toArray();
      for (const plan of plans)
        for (const task of plan.tasks)
          result.set('task:' + plan.weekId + ':' + task.id, {
            title: task.title,
            status: task.status,
            date: task.date,
          });
    }
    return result;
  }
  resourceQuery(input: ResourceQuery) {
    const query: mongo.Document = {};
    if (input.status !== 'all')
      query.archivedAt = input.status === 'archived' ? { $ne: null } : null;
    if (input.categoryId) query.categoryId = input.categoryId;
    if (input.provider) query.provider = input.provider;
    if (input.search?.trim()) {
      const literal = input.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      query.$or = ['title', 'description', 'url', 'provider'].map((field) => ({
        [field]: { $regex: literal, $options: 'i' },
      }));
    }
    return query;
  }
}
