import { BadRequestException } from '@nestjs/common';
import { isUtcInstant, validateBackupHistory } from '../../../../common/backup-validation';
import type { LegacyBackupData } from '../../../backup/persistence/interfaces/backup.interface';
import {
  DEFAULT_RESOURCE_CATEGORIES,
  RESOURCE_COLORS,
  RESOURCE_ICONS,
} from '../../persistence/enums/resource.enums';
import { checkedTarget, resourceNameKey, resourceTargetKey, resourceUrl } from './resource-rules';

export function validateResourcesBackup(data: LegacyBackupData, exportedAt: string) {
  const invalid = (): never => {
    throw new BadRequestException({
      code: 'INVALID_BACKUP',
      message: 'Resource backup metadata or relationships are invalid.',
    });
  };
  const shape = (row: object, keys: string[]) => {
    if (Object.keys(row).some((key) => !keys.includes(key))) invalid();
  };
  const text = (value: unknown, max: number, empty = false) => {
    if (typeof value !== 'string' || value.length > max || (!empty && !value.trim())) invalid();
  };
  const stamp = (value: unknown) => {
    if (!isUtcInstant(value, exportedAt)) invalid();
  };
  const dates = (row: { createdAt: string; updatedAt: string; archivedAt: string | null }) => {
    if (row.archivedAt === undefined) invalid();
    validateBackupHistory(row, exportedAt, invalid);
  };
  const categories = data.resourceCategories ?? [],
    resources = data.resources ?? [],
    links = data.resourceLinks ?? [];
  if (categories.length > 200) invalid();
  const categoryIds = new Set(categories.map((row) => row.id)),
    resourceIds = new Set(resources.map((row) => row.id));
  const goals = new Set(data.goals.map((row) => row.id));
  const tasks = new Set(
    data.weeklyPlans.flatMap((plan) => plan.tasks.map((task) => plan.weekId + ':' + task.id)),
  );
  const names = new Set<string>(),
    defaults = new Set<string>(),
    urls = new Set<string>(),
    associations = new Set<string>();
  for (const row of categories) {
    shape(row, [
      'id',
      'name',
      'nameKey',
      'defaultKey',
      'icon',
      'color',
      'sortOrder',
      'archivedAt',
      'createdAt',
      'updatedAt',
    ]);
    text(row.name, 160);
    text(row.nameKey, 160);
    if (
      row.name !== row.name.trim() ||
      row.nameKey !== resourceNameKey(row.name) ||
      names.has(row.nameKey) ||
      !(RESOURCE_ICONS as readonly string[]).includes(row.icon) ||
      !(RESOURCE_COLORS as readonly string[]).includes(row.color) ||
      !Number.isInteger(row.sortOrder) ||
      row.sortOrder < 0 ||
      row.sortOrder > 100000
    )
      invalid();
    names.add(row.nameKey);
    if (row.defaultKey !== undefined) {
      if (
        !DEFAULT_RESOURCE_CATEGORIES.some((item) => item.defaultKey === row.defaultKey) ||
        defaults.has(row.defaultKey)
      )
        invalid();
      defaults.add(row.defaultKey);
    }
    dates(row);
  }
  for (const row of resources) {
    shape(row, [
      'id',
      'categoryId',
      'title',
      'url',
      'normalizedUrl',
      'provider',
      'description',
      'archivedAt',
      'createdAt',
      'updatedAt',
    ]);
    text(row.title, 240);
    text(row.provider, 80);
    text(row.description, 5000, true);
    if (
      row.title !== row.title.trim() ||
      row.provider !== row.provider.trim() ||
      !categoryIds.has(row.categoryId)
    )
      invalid();
    let parsed: ReturnType<typeof resourceUrl>;
    try {
      parsed = resourceUrl(row.url);
    } catch {
      return invalid();
    }
    if (
      parsed.url !== row.url ||
      parsed.normalizedUrl !== row.normalizedUrl ||
      urls.has(row.normalizedUrl)
    )
      invalid();
    urls.add(row.normalizedUrl);
    dates(row);
  }
  for (const row of links) {
    shape(row, ['id', 'resourceId', 'targetType', 'targetRef', 'createdAt']);
    try {
      checkedTarget(row);
    } catch {
      return invalid();
    }
    const key = row.resourceId + ':' + resourceTargetKey(row);
    if (
      !resourceIds.has(row.resourceId) ||
      !(row.targetType === 'goal' ? goals : tasks).has(row.targetRef) ||
      associations.has(key)
    )
      invalid();
    associations.add(key);
    stamp(row.createdAt);
  }
}
