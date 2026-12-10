import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { randomUUID } from 'node:crypto';
import { Connection, Types } from 'mongoose';
import type { ClientSession } from 'mongoose';
import { ApplicationClock } from '../../../../common/application-clock';
import { applicationRevision } from '../../../../database/application-write';
import { assertEditVersion } from '../../../../database/edit-version';
import { requireResearchPermissions } from '../../../../database/research-scope';
import type { ResearchContext } from '../../../../database/research-scope';
import { ResearchWriteService } from '../../../../database/research-write.service';
import { ResearchPreviewService } from '../../../../database/research-preview.service';
import { WorkspacePermission as Permission } from '../../../workspaces/business/permissions';
import type {
  CategoryQuery,
  CreateResourceDto,
  ResourceCategoryDto,
  ResourceCategoryOrderDto,
  ResourceDeleteDto,
  ResourceFieldsDto,
  ResourceLinksDto,
  ResourcePageQuery,
  ResourceLinksQuery,
  ResourceActivitiesQuery,
  ResourceQuery,
} from '../../api/dtos/resource.dto';
import { DEFAULT_RESOURCE_CATEGORIES } from '../../persistence/enums/resource.enums';
import type {
  ResourceCategory,
  ResourceLink,
  ResourceRecord,
  ResourceTargetRef,
} from '../../persistence/interfaces/resource.interface';
import { ResourcesRepository } from '../../persistence/repositories/resources.repository';
import {
  checkedTarget,
  pagination,
  resourceNameKey,
  resourceProvider,
  resourceTargetKey,
  resourceUrl,
} from './resource-rules';

export function categoryResponse(row: ResourceCategory) {
  return {
    id: row._id.toString(),
    editVersion: row.editVersion,
    name: row.name,
    defaultKey: row.defaultKey ?? null,
    icon: row.icon,
    color: row.color,
    sortOrder: row.sortOrder,
    archivedAt: row.archivedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
export function resourceResponse(row: ResourceRecord) {
  return {
    id: row._id.toString(),
    editVersion: row.editVersion,
    categoryId: row.categoryId,
    title: row.title,
    url: row.url,
    normalizedUrl: row.normalizedUrl,
    provider: row.provider,
    description: row.description,
    archivedAt: row.archivedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
export function linkResponse(row: ResourceLink) {
  return {
    id: row._id.toString(),
    resourceId: row.resourceId,
    targetType: row.targetType,
    targetRef: row.targetRef,
    createdAt: row.createdAt,
  };
}
@Injectable()
export class ResourcesService {
  constructor(
    @InjectConnection() private readonly connection: Connection,
    private readonly repository: ResourcesRepository,
    private readonly writes: ResearchWriteService,
    private readonly previews: ResearchPreviewService,
    private readonly clock: ApplicationClock,
  ) {}
  private read<T>(context: ResearchContext, work: (session: ClientSession) => Promise<T>) {
    requireResearchPermissions(context, [Permission.RESOURCE_READ]);
    return this.connection.transaction(work, { readConcern: { level: 'snapshot' } });
  }
  private async write<T>(context: ResearchContext, work: (session: ClientSession) => Promise<T>) {
    try {
      return await this.writes.run(context, [Permission.RESOURCE_MANAGE], work);
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000)
        throw new ConflictException({
          code: 'RESOURCE_DUPLICATE',
          message:
            'A matching resource, category or association already exists. Read the latest state before reusing it.',
        });
      throw error;
    }
  }
  private async category(id: string, session: ClientSession, context: ResearchContext) {
    const row = await this.repository.get('resource_categories', id, session, context);
    if (!row) throw new NotFoundException('Resource category not found.');
    return row;
  }
  private async resource(id: string, session: ClientSession, context: ResearchContext) {
    const row = await this.repository.get('resources', id, session, context);
    if (!row) throw new NotFoundException('Resource not found.');
    return row;
  }
  private async targets(
    targets: ResourceTargetRef[],
    session: ClientSession,
    context: ResearchContext,
  ) {
    const unique = new Set<string>();
    for (const input of targets) {
      const target = checkedTarget(input),
        key = resourceTargetKey(target);
      if (unique.has(key)) throw new BadRequestException('Select each activity once.');
      unique.add(key);
      requireResearchPermissions(context, [
        target.targetType === 'task' ? Permission.PLAN_READ : Permission.GOAL_READ,
      ]);
      if (!(await this.repository.targetExists(target, session, context)))
        throw new BadRequestException('A linked activity does not exist in this workspace.');
    }
  }
  listCategories(query: CategoryQuery, context: ResearchContext) {
    return this.read(context, async (session) => {
      const filter =
        query.status === 'all'
          ? {}
          : { archivedAt: query.status === 'archived' ? { $ne: null } : null };
      const result = await this.repository.page(
        'resource_categories',
        filter,
        { sortOrder: 1, _id: 1 },
        query.page,
        query.pageSize,
        session,
        context,
      );
      return {
        items: result.rows.map(categoryResponse),
        pagination: pagination(query.page, query.pageSize, result.total),
        revision: await applicationRevision(this.connection, session, context),
      };
    });
  }
  async initializeCategories(context: ResearchContext) {
    requireResearchPermissions(context, [Permission.RESOURCE_MANAGE]);
    const available = await this.read(context, async (session) => {
      const rows = await this.repository.page(
        'resource_categories',
        {},
        { sortOrder: 1, _id: 1 },
        1,
        200,
        session,
        context,
      );
      return DEFAULT_RESOURCE_CATEGORIES.map(
        (item) =>
          rows.rows.find((row) => row.defaultKey === item.defaultKey) ??
          rows.rows.find((row) => row.nameKey === resourceNameKey(item.name)),
      );
    });
    // Avoid revision churn on every authenticated entry. Missing defaults are still
    // rechecked inside the guarded transaction; a concurrent initialization is safe.
    if (available.every((row) => !!row))
      return { items: available.map((row) => categoryResponse(row)) };
    return this.write(context, (session) => this.initializeCategoriesInside(session, context));
  }
  async initializeCategoriesInside(session: ClientSession, context: ResearchContext) {
    const now = this.clock.now(),
      rows: ResourceCategory[] = [];
    for (const [sortOrder, item] of DEFAULT_RESOURCE_CATEGORIES.entries()) {
      const existing = await this.repository.one(
        'resource_categories',
        { defaultKey: item.defaultKey },
        session,
        context,
      );
      if (existing) {
        rows.push(existing);
        continue;
      }
      const matchingName = await this.repository.one(
        'resource_categories',
        { nameKey: resourceNameKey(item.name) },
        session,
        context,
      );
      // A customized category already makes this name available. Keep its identity,
      // archive state and ordering; never relabel a custom category as a default.
      if (matchingName) {
        rows.push(matchingName);
        continue;
      }
      await this.capacity(session, context);
      const row: ResourceCategory = {
        _id: new Types.ObjectId(),
        workspaceId: new Types.ObjectId(context.workspaceId),
        editVersion: randomUUID(),
        ...item,
        nameKey: resourceNameKey(item.name),
        sortOrder,
        archivedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      await this.repository.insert('resource_categories', row, session, context);
      rows.push(row);
    }
    return { items: rows.map(categoryResponse) };
  }
  private async capacity(session: ClientSession, context: ResearchContext) {
    if ((await this.repository.count('resource_categories', {}, session, context)) >= 200)
      throw new ConflictException(
        'A workspace supports up to 200 resource categories, including archived categories.',
      );
  }
  createCategory(input: ResourceCategoryDto, context: ResearchContext) {
    return this.write(context, async (session) => {
      await this.capacity(session, context);
      const now = this.clock.now();
      const maximum = await this.repository.page(
        'resource_categories',
        {},
        { sortOrder: -1, _id: -1 },
        1,
        1,
        session,
        context,
      );
      const row: ResourceCategory = {
        _id: new Types.ObjectId(),
        workspaceId: new Types.ObjectId(context.workspaceId),
        editVersion: randomUUID(),
        name: input.name.trim(),
        nameKey: resourceNameKey(input.name),
        icon: input.icon,
        color: input.color,
        sortOrder: Math.min((maximum.rows[0]?.sortOrder ?? -1) + 1, 100000),
        archivedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      await this.repository.insert('resource_categories', row, session, context);
      return categoryResponse(row);
    });
  }
  editCategory(
    id: string,
    input: ResourceCategoryDto,
    version: string | undefined,
    context: ResearchContext,
  ) {
    return this.write(context, async (session) => {
      const row = await this.category(id, session, context);
      assertEditVersion(row, version);
      const fields = {
        name: input.name.trim(),
        nameKey: resourceNameKey(input.name),
        icon: input.icon,
        color: input.color,
        editVersion: randomUUID(),
        updatedAt: this.clock.now(),
      };
      await this.repository.update('resource_categories', id, fields, session, context);
      return categoryResponse({ ...row, ...fields });
    });
  }
  archiveCategory(
    id: string,
    archived: boolean,
    version: string | undefined,
    context: ResearchContext,
  ) {
    return this.write(context, async (session) => {
      const row = await this.category(id, session, context);
      assertEditVersion(row, version);
      const now = this.clock.now(),
        fields = {
          archivedAt: archived ? (row.archivedAt ?? now) : null,
          updatedAt: now,
          editVersion: randomUUID(),
        };
      await this.repository.update('resource_categories', id, fields, session, context);
      return categoryResponse({ ...row, ...fields });
    });
  }
  reorderCategories(input: ResourceCategoryOrderDto, context: ResearchContext) {
    return this.write(context, async (session) => {
      if ((await applicationRevision(this.connection, session, context)) !== input.revision + 1)
        throw new ConflictException('The workspace changed. Reload category order.');
      const result = await this.repository.page(
        'resource_categories',
        { archivedAt: null },
        { sortOrder: 1, _id: 1 },
        1,
        200,
        session,
        context,
      );
      if (
        input.categoryIds.length !== result.total ||
        result.rows.some((row) => !input.categoryIds.includes(row._id.toString()))
      )
        throw new BadRequestException('Supply every active category exactly once.');
      const now = this.clock.now();
      for (const [sortOrder, id] of input.categoryIds.entries())
        await this.repository.update(
          'resource_categories',
          id,
          { sortOrder, updatedAt: now, editVersion: randomUUID() },
          session,
          context,
        );
      return { saved: true };
    });
  }
  deleteCategory(
    id: string,
    confirmation: string,
    version: string | undefined,
    context: ResearchContext,
  ) {
    return this.write(context, async (session) => {
      const row = await this.category(id, session, context);
      assertEditVersion(row, version);
      if (confirmation !== 'DELETE CATEGORY')
        throw new BadRequestException('Confirm DELETE CATEGORY.');
      if (row.defaultKey)
        throw new ConflictException('Default categories can be archived, not permanently deleted.');
      if (await this.repository.count('resources', { categoryId: id }, session, context))
        throw new ConflictException({
          code: 'RESOURCE_CATEGORY_IN_USE',
          message:
            'Reassign all resources in this category, including archived resources, before deleting it.',
        });
      await this.repository.remove('resource_categories', { _id: row._id }, session, context);
      return { deleted: true };
    });
  }
  list(query: ResourceQuery, context: ResearchContext) {
    return this.read(context, async (session) => {
      const sort =
        query.sort === 'title'
          ? { title: 1 as const, _id: 1 as const }
          : {
              [query.sort === 'created' ? 'createdAt' : 'updatedAt']: -1 as const,
              _id: -1 as const,
            };
      const result = await this.repository.page(
        'resources',
        this.repository.resourceQuery(query),
        sort,
        query.page,
        query.pageSize,
        session,
        context,
      );
      return {
        items: await this.withCounts(result.rows, session, context),
        pagination: pagination(query.page, query.pageSize, result.total),
      };
    });
  }
  activities(query: ResourceActivitiesQuery, context: ResearchContext) {
    requireResearchPermissions(context, [
      query.targetType === 'task' ? Permission.PLAN_READ : Permission.GOAL_READ,
    ]);
    return this.read(context, async (session) => {
      await this.resource(query.resourceId, session, context);
      const result = await this.repository.activities(query, session, context);
      const linked = await this.repository.existingLinks(
        result.items.map((target) => ({
          resourceId: query.resourceId,
          target: { targetType: target.targetType, targetRef: target.targetRef },
        })),
        session,
        context,
      );
      return {
        items: result.items.map((target) => ({
          ...target,
          linked: linked.some(
            (link) => link.targetType === target.targetType && link.targetRef === target.targetRef,
          ),
        })),
        pagination: pagination(query.page, query.pageSize, result.total),
      };
    });
  }
  detail(id: string, context: ResearchContext) {
    return this.read(
      context,
      async (session) =>
        (await this.withCounts([await this.resource(id, session, context)], session, context))[0],
    );
  }
  private async withCounts(
    rows: ResourceRecord[],
    session: ClientSession,
    context: ResearchContext,
  ) {
    const counts = await this.repository.counts(
      rows.map((row) => row._id.toString()),
      session,
      context,
    );
    return rows.map((row) => ({
      ...resourceResponse(row),
      linkCounts: counts.get(row._id.toString()) ?? { tasks: 0, goals: 0, total: 0 },
    }));
  }
  create(input: CreateResourceDto, context: ResearchContext) {
    const parsed = resourceUrl(input.url);
    return this.write(context, async (session) => {
      await this.targets(input.links ?? [], session, context);
      const category = await this.category(input.categoryId, session, context);
      let row = await this.repository.one(
        'resources',
        { normalizedUrl: parsed.normalizedUrl },
        session,
        context,
      );
      let reused = false;
      if (row) {
        if (!input.reuseExisting)
          throw new ConflictException({
            code: 'RESOURCE_DUPLICATE',
            message: 'This URL is already saved. Explicitly reuse the existing resource.',
            resourceId: row._id.toString(),
            archived: !!row.archivedAt,
            details: [{ resourceId: row._id.toString(), archived: !!row.archivedAt }],
          });
        reused = true;
        if (row.archivedAt && !input.archivedResolution)
          throw new ConflictException('Explicitly reuse or restore the archived resource.');
        if (row.archivedAt && input.archivedResolution === 'restore') {
          const fields = {
            archivedAt: null,
            updatedAt: this.clock.now(),
            editVersion: randomUUID(),
          };
          await this.repository.update('resources', row._id.toString(), fields, session, context);
          row = { ...row, ...fields };
        }
      } else {
        if (category.archivedAt)
          throw new ConflictException(
            'Restore this category or select an active category before creating a resource.',
          );
        const now = this.clock.now();
        row = {
          _id: new Types.ObjectId(),
          workspaceId: new Types.ObjectId(context.workspaceId),
          editVersion: randomUUID(),
          categoryId: input.categoryId,
          title: input.title.trim(),
          ...parsed,
          provider: input.provider?.trim() ?? resourceProvider(parsed.normalizedUrl),
          description: input.description ?? '',
          archivedAt: null,
          createdAt: now,
          updatedAt: now,
        };
        await this.repository.insert('resources', row, session, context);
      }
      for (const target of input.links ?? [])
        await this.repository.addLink(
          row._id.toString(),
          target,
          this.clock.now(),
          session,
          context,
        );
      return { resource: resourceResponse(row), reused };
    });
  }
  edit(
    id: string,
    input: ResourceFieldsDto,
    version: string | undefined,
    context: ResearchContext,
  ) {
    const parsed = resourceUrl(input.url);
    return this.write(context, async (session) => {
      const row = await this.resource(id, session, context);
      assertEditVersion(row, version);
      const category = await this.category(input.categoryId, session, context);
      if (category.archivedAt && input.categoryId !== row.categoryId)
        throw new ConflictException('Select an active category.');
      const fields = {
        categoryId: input.categoryId,
        title: input.title.trim(),
        ...parsed,
        provider: input.provider?.trim() ?? row.provider,
        description: input.description ?? row.description,
        updatedAt: this.clock.now(),
        editVersion: randomUUID(),
      };
      await this.repository.update('resources', id, fields, session, context);
      return resourceResponse({ ...row, ...fields });
    });
  }
  archive(id: string, archived: boolean, version: string | undefined, context: ResearchContext) {
    return this.write(context, async (session) => {
      const row = await this.resource(id, session, context);
      assertEditVersion(row, version);
      const now = this.clock.now(),
        fields = {
          archivedAt: archived ? (row.archivedAt ?? now) : null,
          updatedAt: now,
          editVersion: randomUUID(),
        };
      await this.repository.update('resources', id, fields, session, context);
      return resourceResponse({ ...row, ...fields });
    });
  }
  previewDelete(id: string, context: ResearchContext) {
    return this.read(context, async (session) => {
      const row = await this.resource(id, session, context),
        impact = await this.repository.linkImpact(id, session, context),
        revision = await applicationRevision(this.connection, session, context);
      const payload = { id, editVersion: row.editVersion, impact };
      return {
        ...payload,
        revision,
        digest: this.previews.proof('resource-delete', context, payload, revision),
        confirmation: 'DELETE RESOURCE',
      };
    });
  }
  delete(
    id: string,
    input: ResourceDeleteDto,
    version: string | undefined,
    context: ResearchContext,
  ) {
    return this.write(context, async (session) => {
      const row = await this.resource(id, session, context);
      assertEditVersion(row, version);
      if (input.confirmation !== 'DELETE RESOURCE')
        throw new BadRequestException(
          'Confirm DELETE RESOURCE and the previewed association impact.',
        );
      if ((await applicationRevision(this.connection, session, context)) !== input.revision + 1)
        throw new ConflictException('The workspace changed. Preview deletion again.');
      const payload = {
        id,
        editVersion: row.editVersion,
        impact: await this.repository.linkImpact(id, session, context),
      };
      if (!this.previews.verify('resource-delete', context, payload, input.revision, input.digest))
        throw new ConflictException('Deletion preview is invalid. Preview again.');
      await this.repository.remove('resource_links', { resourceId: id }, session, context);
      await this.repository.remove('resources', { _id: row._id }, session, context);
      return { deleted: true, removedLinks: payload.impact.total };
    });
  }
  link(id: string, input: ResourceLinksDto, context: ResearchContext) {
    return this.write(context, async (session) => {
      const row = await this.resource(id, session, context);
      if (row.archivedAt && !input.allowArchived)
        throw new ConflictException('Confirm linking an archived resource explicitly.');
      await this.targets(input.links, session, context);
      const links: ResourceLink[] = [];
      for (const target of input.links)
        links.push(await this.repository.addLink(id, target, this.clock.now(), session, context));
      return { items: links.map(linkResponse) };
    });
  }
  unlink(id: string, linkId: string, context: ResearchContext) {
    return this.write(context, async (session) => {
      await this.resource(id, session, context);
      const row = await this.repository.get('resource_links', linkId, session, context);
      if (!row || row.resourceId !== id)
        throw new NotFoundException('Resource association not found.');
      await this.repository.remove(
        'resource_links',
        { _id: row._id, resourceId: id },
        session,
        context,
      );
      return { unlinked: true };
    });
  }
  links(id: string, query: ResourceLinksQuery, context: ResearchContext) {
    requireResearchPermissions(
      context,
      query.targetType === 'task'
        ? [Permission.PLAN_READ]
        : query.targetType === 'goal'
          ? [Permission.GOAL_READ]
          : [Permission.PLAN_READ, Permission.GOAL_READ],
    );
    return this.read(context, async (session) => {
      await this.resource(id, session, context);
      const result = await this.repository.page(
        'resource_links',
        { resourceId: id, ...(query.targetType ? { targetType: query.targetType } : {}) },
        { createdAt: -1, _id: -1 },
        query.page,
        query.pageSize,
        session,
        context,
      );
      const labels = await this.repository.targetLabels(result.rows, session, context);
      return {
        items: result.rows.map((row) => ({
          ...linkResponse(row),
          target: labels.get(row.targetType + ':' + row.targetRef) ?? null,
        })),
        pagination: pagination(query.page, query.pageSize, result.total),
      };
    });
  }
  byTarget(target: ResourceTargetRef, query: ResourcePageQuery, context: ResearchContext) {
    return this.read(context, async (session) => {
      await this.targets([target], session, context);
      const result = await this.repository.page(
        'resource_links',
        target,
        { createdAt: -1, _id: -1 },
        query.page,
        query.pageSize,
        session,
        context,
      );
      const resources = await this.repository.resourcesForIds(
        [...new Set(result.rows.map((row) => row.resourceId))],
        session,
        context,
      );
      const byId = new Map(resources.map((row) => [row._id.toString(), resourceResponse(row)]));
      return {
        items: result.rows.map((row) => ({
          ...linkResponse(row),
          resource: byId.get(row.resourceId),
        })),
        pagination: pagination(query.page, query.pageSize, result.total),
      };
    });
  }
}
