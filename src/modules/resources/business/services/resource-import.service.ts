import { BadRequestException, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Types } from 'mongoose';
import type { ClientSession } from 'mongoose';
import type { ResearchContext } from '../../../../database/research-scope';
import { requireResearchPermissions } from '../../../../database/research-scope';
import { ApplicationClock } from '../../../../common/application-clock';
import { WorkspacePermission as Permission } from '../../../workspaces/business/permissions';
import { legacyObjectiveId } from '../../../goals/business/services/goal-migration';
import { planningDigest } from '../../../weekly-plans/business/services/planning-rules';
import type {
  WeeklyImportInput,
  WeeklyPlanRecord,
} from '../../../weekly-plans/persistence/interfaces/weekly-plan.interface';
import type { GoalProjection } from '../../../weekly-plans/business/services/planning-goals.service';
import type { ResourceImportResolutionsDto } from '../../api/dtos/resource-import.dto';
import type {
  ResourceCategory,
  ResourceRecord,
  ResourceTargetRef,
} from '../../persistence/interfaces/resource.interface';
import { ResourcesRepository } from '../../persistence/repositories/resources.repository';
import { categoryResponse, resourceResponse } from './resources.service';
import {
  checkedTarget,
  resourceNameKey,
  resourceProvider,
  resourceTargetKey,
  resourceUrl,
} from './resource-rules';

export interface ImportIssue {
  code: string;
  id: string;
  message: string;
  resourceTitle?: string;
  existingCategory?: string;
  importedCategory?: string;
}
interface CategoryDecision {
  row: ResourceCategory;
  action: 'create' | 'restore' | 'reuse';
}
interface ResourceDecision {
  row: ResourceRecord;
  action: 'create' | 'restore' | 'reuse';
  sourceId: string;
}
export interface ResourceImportProjection {
  proposedCategories: { name: string; nameKey: string }[];
  categories: CategoryDecision[];
  resources: ResourceDecision[];
  links: { resourceId: string; target: ResourceTargetRef; exists: boolean }[];
  issues: ImportIssue[];
}
@Injectable()
export class ResourceImportService {
  constructor(
    private readonly repository: ResourcesRepository,
    private readonly clock: ApplicationClock,
  ) {}
  async project(
    input: WeeklyImportInput,
    plans: Map<string, WeeklyPlanRecord>,
    goals: GoalProjection['goals'],
    resolutions: ResourceImportResolutionsDto | undefined,
    session: ClientSession,
    context: ResearchContext,
    goalReview?: GoalProjection['importReview'],
  ): Promise<ResourceImportProjection> {
    requireResearchPermissions(context, [Permission.RESOURCE_READ, Permission.RESOURCE_MANAGE]);
    const draft = input.resourceImport!;
    const result: ResourceImportProjection = {
      categories: [],
      resources: [],
      links: [],
      issues: [],
      proposedCategories: [],
    };
    const issue = (
      code: string,
      id: string,
      message: string,
      details: Partial<
        Pick<ImportIssue, 'resourceTitle' | 'existingCategory' | 'importedCategory'>
      > = {},
    ) => result.issues.push({ code, id, message, ...details });
    const unique = (values: string[], name: string) => {
      if (new Set(values).size !== values.length)
        throw new BadRequestException('Duplicate ' + name + ' in resource import.');
    };
    unique(
      draft.resources.map((row) => row.id),
      'resource ID',
    );
    const parsed = draft.resources.map((row) => resourceUrl(row.url));
    unique(
      parsed.map((row) => row.normalizedUrl),
      'normalized URL',
    );
    unique(
      (resolutions?.categories ?? []).map((row) => resourceNameKey(row.category)),
      'category resolution',
    );
    unique(
      (resolutions?.archivedResources ?? []).map((row) => row.resourceId),
      'archived resource resolution',
    );
    unique(
      (resolutions?.goals ?? []).map((row) => row.sourceId),
      'goal mapping',
    );
    const sourceById = new Map(draft.resources.map((row) => [row.id, row]));
    const categoryNames = new Set(draft.resources.map((row) => resourceNameKey(row.category)));
    if (
      resolutions?.categories?.some((row) => !categoryNames.has(resourceNameKey(row.category))) ||
      resolutions?.archivedResources?.some((row) => !sourceById.has(row.resourceId)) ||
      resolutions?.goals?.some(
        (row) => !draft.links?.goals?.some((link) => link.goalId === row.sourceId),
      )
    )
      throw new BadRequestException('Resource resolutions must refer to entries in this import.');
    const now = this.clock.now(),
      workspaceId = new Types.ObjectId(context.workspaceId);
    const categories = await this.repository.page(
      'resource_categories',
      {},
      { sortOrder: 1, _id: 1 },
      1,
      200,
      session,
      context,
    );
    const existingResources = draft.resources.length
      ? (
          await this.repository.page(
            'resources',
            { normalizedUrl: { $in: parsed.map((row) => row.normalizedUrl) } },
            { _id: 1 },
            1,
            100,
            session,
            context,
          )
        ).rows
      : [];
    const byUrl = new Map(existingResources.map((row) => [row.normalizedUrl, row]));
    const categoryByName = new Map<string, CategoryDecision | undefined>();
    let order = Math.max(-1, ...categories.rows.map((row) => row.sortOrder));
    for (const source of draft.resources) {
      const key = resourceNameKey(source.category);
      if (categoryByName.has(key)) continue;
      const choice = resolutions?.categories?.find((row) => resourceNameKey(row.category) === key);
      let row = categories.rows.find((row) => row.nameKey === key);
      if (choice?.action === 'map') {
        row = categories.rows.find((row) => row._id.toString() === choice.categoryId);
        if (!row) {
          issue(
            'RESOURCE_CATEGORY_CONFLICT',
            key,
            'Select an existing category in this workspace.',
          );
          categoryByName.set(key, undefined);
          continue;
        }
      } else if (choice?.categoryId)
        throw new BadRequestException('categoryId is accepted only for a category mapping.');
      if (!row) {
        result.proposedCategories.push({ name: source.category.trim(), nameKey: key });
        if (choice?.action !== 'create') {
          issue(
            'RESOURCE_CATEGORY_REQUIRED',
            key,
            'Unknown category: ' +
              source.category.trim() +
              '. Explicitly create it or map it to an existing category.',
          );
          categoryByName.set(key, undefined);
          continue;
        }
        if (
          categories.total + result.categories.filter((item) => item.action === 'create').length >=
          200
        ) {
          issue(
            'RESOURCE_CATEGORY_LIMIT',
            key,
            'The workspace category limit is 200, including archived categories.',
          );
          categoryByName.set(key, undefined);
          continue;
        }
        row = {
          _id: new Types.ObjectId(
            planningDigest([context.workspaceId, 'resource-category', key]).slice(0, 24),
          ),
          workspaceId,
          editVersion: randomUUID(),
          name: source.category.trim(),
          nameKey: key,
          icon: 'link',
          color: 'purple',
          sortOrder: Math.min(++order, 100000),
          archivedAt: null,
          createdAt: now,
          updatedAt: now,
        };
        const decision: CategoryDecision = { row, action: 'create' };
        categoryByName.set(key, decision);
        result.categories.push(decision);
        continue;
      }
      if (choice?.action === 'create') {
        issue(
          'RESOURCE_CATEGORY_CONFLICT',
          key,
          'This category already exists. Map or reuse it explicitly.',
        );
        categoryByName.set(key, undefined);
        continue;
      }
      if (row.archivedAt && choice?.action !== 'restore' && choice?.action !== 'reuse') {
        issue(
          'RESOURCE_CATEGORY_ARCHIVED',
          key,
          'Explicitly restore or reuse the archived category.',
        );
        categoryByName.set(key, undefined);
        continue;
      }
      const decision: CategoryDecision = {
        row:
          choice?.action === 'restore'
            ? { ...row, archivedAt: null, updatedAt: now, editVersion: randomUUID() }
            : row,
        action: row.archivedAt && choice?.action === 'restore' ? 'restore' : 'reuse',
      };
      categoryByName.set(key, decision);
      const prior = result.categories.find((item) => item.row._id.equals(decision.row._id));
      if (!prior) result.categories.push(decision);
      else if (decision.action === 'restore') {
        prior.action = 'restore';
        prior.row = decision.row;
      }
    }
    for (const decision of categoryByName.values()) {
      if (!decision) continue;
      const final = result.categories.find((item) => item.row._id.equals(decision.row._id));
      if (final?.action === 'restore') decision.row = final.row;
    }
    for (const [index, source] of draft.resources.entries()) {
      const categoryKey = resourceNameKey(source.category),
        category = categoryByName.get(categoryKey);
      if (!category) continue;
      const urls = parsed[index],
        existing = byUrl.get(urls.normalizedUrl);
      const choice = resolutions?.archivedResources?.find((row) => row.resourceId === source.id);
      if (choice && !existing?.archivedAt)
        throw new BadRequestException(
          'An archived-resource resolution requires a currently archived matching URL.',
        );
      if (existing) {
        if (
          existing.categoryId !== category.row._id.toString() &&
          !resolutions?.categories?.some((row) => resourceNameKey(row.category) === categoryKey)
        ) {
          issue(
            'RESOURCE_CATEGORY_CONFLICT',
            source.id,
            'The existing URL has a different category. Explicitly acknowledge a category mapping or reuse; existing metadata will be preserved.',
            {
              resourceTitle: source.title,
              existingCategory:
                categories.rows.find((row) => row._id.toString() === existing.categoryId)?.name ??
                'Unavailable category',
              importedCategory: source.category,
            },
          );
          continue;
        }
        if (existing.archivedAt && !choice) {
          issue(
            'RESOURCE_ARCHIVED',
            source.id,
            'Explicitly reuse or restore the archived resource.',
          );
          continue;
        }
        result.resources.push({
          sourceId: source.id,
          action: existing.archivedAt && choice?.action === 'restore' ? 'restore' : 'reuse',
          row:
            choice?.action === 'restore'
              ? { ...existing, archivedAt: null, updatedAt: now, editVersion: randomUUID() }
              : existing,
        });
      } else {
        if (category.row.archivedAt) {
          issue(
            'RESOURCE_CATEGORY_ARCHIVED',
            source.id,
            'Restore the category or map to an active category before adding new resources.',
          );
          continue;
        }
        result.resources.push({
          sourceId: source.id,
          action: 'create',
          row: {
            _id: new Types.ObjectId(
              planningDigest([context.workspaceId, 'resource', urls.normalizedUrl]).slice(0, 24),
            ),
            workspaceId,
            editVersion: randomUUID(),
            categoryId: category.row._id.toString(),
            title: source.title.trim(),
            ...urls,
            provider: source.provider?.trim() ?? resourceProvider(urls.normalizedUrl),
            description: source.description ?? '',
            archivedAt: null,
            createdAt: now,
            updatedAt: now,
          },
        });
      }
    }
    const seen = new Set<string>();
    const attach = (target: ResourceTargetRef, ids: string[]) => {
      const key = resourceTargetKey(target);
      checkedTarget(target);
      for (const id of ids) {
        if (!sourceById.has(id)) {
          issue(
            'RESOURCE_REFERENCE_INVALID',
            key,
            'A resource link references an unknown document-local resource ID.',
          );
          continue;
        }
        const resource = result.resources.find((row) => row.sourceId === id);
        if (!resource) continue;
        const resourceId = resource.row._id.toString(),
          pair = resourceId + ':' + key;
        if (seen.has(pair)) continue;
        seen.add(pair);
        result.links.push({
          resourceId,
          target,
          exists: false,
        });
      }
    };
    for (const link of draft.links?.tasks ?? []) {
      const target: ResourceTargetRef = {
        targetType: 'task',
        targetRef: link.taskId.includes(':') ? link.taskId : input.weekId + ':' + link.taskId,
      };
      checkedTarget(target);
      const [weekId, taskId] = target.targetRef.split(':'),
        plan = plans.get(weekId);
      if (
        !(plan
          ? plan.tasks.some((task) => task.id === taskId)
          : await this.repository.targetExists(target, session, context))
      ) {
        issue(
          'RESOURCE_TARGET_INVALID',
          target.targetRef,
          'The task does not exist after the safe merge. Linking never creates or resurrects activities.',
        );
        continue;
      }
      attach(target, link.resourceIds);
    }
    const importedPlan = plans.get(input.weekId);
    for (const link of draft.links?.goals ?? []) {
      if (input.schemaVersion === 2) {
        const resolution = goalReview?.goals.find((row) => row.sourceId === link.goalId);
        if (resolution?.action === 'skip') continue;
        if (!resolution?.goalId) {
          issue(
            'RESOURCE_TARGET_INVALID',
            link.goalId,
            'Select a declared file-local goal and resolve it before linking resources.',
          );
          continue;
        }
        attach({ targetType: 'goal', targetRef: resolution.goalId }, link.resourceIds);
        continue;
      }
      let identity = /^[a-f0-9]{24}$/.test(link.goalId) ? link.goalId : undefined;
      const index = /^objective:(0|[1-9]\d*)$/.test(link.goalId)
        ? Number(link.goalId.slice(10))
        : undefined;
      const objectiveId =
        index !== undefined && input.objectives?.[index] !== undefined
          ? legacyObjectiveId(input.weekId, index, input.objectives[index])
          : link.goalId;
      const mapped = importedPlan?.objectiveGoalMappings?.find(
        (row) => row.objectiveId === objectiveId,
      )?.goalId;
      if (mapped) identity = mapped;
      const explicit = resolutions?.goals?.find((row) => row.sourceId === link.goalId)?.goalId;
      if (identity && explicit && identity !== explicit) {
        issue(
          'RESOURCE_TARGET_AMBIGUOUS',
          link.goalId,
          'A goal mapping conflicts with an established stable identity.',
        );
        continue;
      }
      identity ??= explicit;
      if (!identity || !goals.some((goal) => goal.id === identity)) {
        issue(
          'RESOURCE_TARGET_INVALID',
          link.goalId,
          'Use an existing goal ID, a verified objective mapping, or explicitly map this alias to an existing goal. Titles never establish identity.',
        );
        continue;
      }
      attach({ targetType: 'goal', targetRef: identity }, link.resourceIds);
    }
    const existingLinks = await this.repository.existingLinks(result.links, session, context);
    const existingPairs = new Set(
      existingLinks.map((link) => link.resourceId + ':' + resourceTargetKey(link)),
    );
    for (const link of result.links)
      link.exists = existingPairs.has(link.resourceId + ':' + resourceTargetKey(link.target));
    return result;
  }
  response(projection: ResourceImportProjection) {
    return {
      proposedCategories: projection.proposedCategories,
      categories: projection.categories.map((item) => ({
        action: item.action,
        category: categoryResponse(item.row),
      })),
      resources: projection.resources.map((item) => ({
        sourceId: item.sourceId,
        action: item.action,
        resource: resourceResponse(item.row),
      })),
      links: projection.links,
      conflicts: projection.issues,
    };
  }
  async persist(
    projection: ResourceImportProjection,
    session: ClientSession,
    context: ResearchContext,
  ) {
    for (const { action, row } of projection.categories) {
      if (action === 'create')
        await this.repository.insert('resource_categories', row, session, context);
      if (action === 'restore')
        await this.repository.update(
          'resource_categories',
          row._id.toString(),
          { archivedAt: null, updatedAt: row.updatedAt, editVersion: row.editVersion },
          session,
          context,
        );
    }
    for (const { action, row } of projection.resources) {
      if (action === 'create') await this.repository.insert('resources', row, session, context);
      if (action === 'restore')
        await this.repository.update(
          'resources',
          row._id.toString(),
          { archivedAt: null, updatedAt: row.updatedAt, editVersion: row.editVersion },
          session,
          context,
        );
    }
    await this.repository.addLinks(projection.links, this.clock.now(), session, context);
  }
}
