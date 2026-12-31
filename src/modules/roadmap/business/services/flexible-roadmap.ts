import { RoadmapStatus } from '../../persistence/enums/roadmap.enums';
import { ISLAND_STYLES } from './island-style';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { randomUUID, createHash } from 'node:crypto';
import type { RoadmapLevel } from '../../persistence/interfaces/roadmap.interface';
import type { RoadmapState } from '../../persistence/interfaces/roadmap-state.interface';
export const ROADMAP_LIMITS = { years: 20, levels: 200, checkpoints: 100, goals: 100 } as const;
export const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export const OBJECT_ID = /^[a-f0-9]{24}$/;
export function roadmapConflict(message: string): never {
  throw new ConflictException({ code: 'ROADMAP_CONFLICT', message });
}
export function orderedLevels<T extends RoadmapLevel>(
  levels: T[],
  state?: RoadmapState | null,
): T[] {
  if (!state) return [...levels].sort((a, b) => a.levelNumber - b.levelNumber);
  const years = new Map(state.years.map((year) => [year.id, year.order]));
  return [...levels].sort((a, b) =>
    a.phase === 'preparation'
      ? -1
      : b.phase === 'preparation'
        ? 1
        : (years.get(a.yearId!) ?? Infinity) - (years.get(b.yearId!) ?? Infinity) ||
          a.order! - b.order!,
  );
}
export function displayLevels<T extends RoadmapLevel>(
  levels: T[],
  state?: RoadmapState | null,
): T[] {
  const years = state ? [...state.years].sort((a, b) => a.order - b.order) : [];
  let number = 0;
  return orderedLevels(levels, state).map((level) => ({
    ...level,
    displayNumber: level.levelNumber === 0 ? 0 : state ? ++number : level.levelNumber,
    yearNumber:
      level.levelNumber === 0
        ? null
        : state
          ? years.findIndex((year) => year.id === level.yearId) + 1
          : level.year,
  }));
}
export function fingerprint(value: unknown): string {
  return createHash('sha256')
    .update(
      JSON.stringify(value, (_key, item: unknown) =>
        item && typeof item === 'object' && !Array.isArray(item)
          ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b)))
          : item,
      ),
    )
    .digest('hex');
}
export function legacyTopology(levels: RoadmapLevel[]): RoadmapState {
  if (!levels.length) return { modelVersion: 2, years: [], nextLevelNumber: 1 };
  const rows = [...levels].sort((a, b) => a.levelNumber - b.levelNumber);
  if (
    rows.length !== 13 ||
    rows.some(
      (level, index) =>
        level.levelNumber !== index ||
        level.year !== (index === 0 ? null : Math.floor((index - 1) / 4) + 1),
    )
  )
    roadmapConflict(
      'Legacy topology is unexpected or Preparation Camp is missing. No migration was applied; inspect the dry-run inventory.',
    );
  return {
    modelVersion: 2,
    nextLevelNumber: 13,
    years: [0, 1, 2].map((index) => ({
      id: randomUUID(),
      order: index + 1,
      title:
        rows[index * 4 + 1].yearTitle ??
        ['Lay the foundations', 'Follow the evidence', 'Make your contribution'][index],
    })),
  };
}
export function attachTopology<T extends RoadmapLevel>(rows: T[], state: RoadmapState): T[] {
  return rows.map((row) => ({
    ...row,
    phase: row.levelNumber === 0 ? 'preparation' : 'research',
    yearId: row.levelNumber === 0 ? null : state.years.find((year) => year.order === row.year)!.id,
    order: row.levelNumber === 0 ? 0 : ((row.levelNumber - 1) % 4) + 1,
  }));
}
/** Shared by commands, migration and backup validation. Never repairs progression. */
export function validateTopology(levels: RoadmapLevel[], state: RoadmapState): void {
  const invalid = (message: string): never => {
    throw new BadRequestException({ code: 'INVALID_ROADMAP', message });
  };
  if (
    state.modelVersion !== 2 ||
    !Array.isArray(state.years) ||
    state.years.length > ROADMAP_LIMITS.years ||
    levels.length > ROADMAP_LIMITS.levels + 1
  )
    invalid('Roadmap exceeds its supported structure limits.');
  const years = new Set<string>(),
    orders = new Set<number>();
  for (const [index, year] of state.years.entries()) {
    if (
      !UUID.test(year.id) ||
      years.has(year.id) ||
      !Number.isSafeInteger(year.order) ||
      year.order < 1 ||
      orders.has(year.order) ||
      (index > 0 && state.years[index - 1].order >= year.order) ||
      typeof year.title !== 'string' ||
      !year.title.trim() ||
      year.title.length > 160 ||
      (year.islandStyle !== undefined && !ISLAND_STYLES.includes(year.islandStyle))
    )
      invalid('Year IDs, order and titles must be valid and unique.');
    years.add(year.id);
    orders.add(year.order);
  }
  if (
    !Number.isSafeInteger(state.nextLevelNumber) ||
    state.nextLevelNumber < 1 ||
    state.nextLevelNumber > 1000000000 ||
    state.nextLevelNumber <= Math.max(0, ...levels.map((level) => level.levelNumber))
  )
    invalid('The next legacy alias must exceed every allocated level alias.');
  const aliases = new Set<number>(),
    identities = new Set<string>(),
    positions = new Set<string>();
  let camp: RoadmapLevel | undefined;
  const time = (value: Date | string | null | undefined) =>
    value instanceof Date || typeof value === 'string' ? new Date(value).getTime() : NaN;
  for (const level of levels) {
    const created = time(level.createdAt),
      updated = time(level.updatedAt);
    if (
      !Number.isFinite(created) ||
      !Number.isFinite(updated) ||
      created > updated ||
      (level.completedAt &&
        (!Number.isFinite(time(level.completedAt)) ||
          time(level.completedAt) < created ||
          time(level.completedAt) > updated))
    )
      invalid('Level timestamps or completion history are inconsistent.');
    if (
      !Object.values(RoadmapStatus).includes(level.status) ||
      typeof level.title !== 'string' ||
      !level.title.trim() ||
      level.title.length > 160 ||
      typeof level.description !== 'string' ||
      level.description.length > 3000 ||
      !Array.isArray(level.objectives) ||
      level.objectives.length > 20 ||
      level.objectives.some(
        (value) => typeof value !== 'string' || !value.trim() || value.length > 300,
      )
    )
      invalid('Level content or progression state is invalid.');
    if (
      !Number.isSafeInteger(level.levelNumber) ||
      level.levelNumber < 0 ||
      level.levelNumber >= 1000000000 ||
      aliases.has(level.levelNumber)
    )
      invalid('Level aliases must be unique nonnegative integers.');
    aliases.add(level.levelNumber);
    if (level.phase === 'preparation') {
      if (
        camp ||
        level.levelNumber !== 0 ||
        level.yearId != null ||
        level.order !== 0 ||
        level.status === RoadmapStatus.Locked
      )
        invalid('Preparation Camp must be separate and current or completed.');
      camp = level;
    } else if (
      level.phase !== 'research' ||
      !years.has(level.yearId!) ||
      !Number.isSafeInteger(level.order) ||
      level.order! < 1
    )
      invalid('A research level requires an existing year and append order.');
    const key = level.yearId + ':' + level.order;
    if (positions.has(key)) invalid('Duplicate level ordering.');
    positions.add(key);
    if (!Array.isArray(level.checkpoints) || level.checkpoints.length > ROADMAP_LIMITS.checkpoints)
      invalid('Use at most 100 checkpoints per level.');
    const local = new Set<string>();
    for (const checkpoint of level.checkpoints) {
      for (const value of [checkpoint.validatedAt, checkpoint.firstValidatedAt])
        if (
          value !== null &&
          (!Number.isFinite(time(value)) || time(value) < created || time(value) > updated)
        )
          invalid('Checkpoint history lies outside its level timestamps.');
      if (
        checkpoint.validatedAt &&
        checkpoint.firstValidatedAt &&
        time(checkpoint.firstValidatedAt) > time(checkpoint.validatedAt)
      )
        invalid('Checkpoint validation chronology is invalid.');
      if (
        typeof checkpoint.id !== 'string' ||
        !/^[a-z0-9][a-z0-9_-]{0,99}$/.test(checkpoint.id) ||
        typeof checkpoint.title !== 'string' ||
        !checkpoint.title.trim() ||
        checkpoint.title.length > 300 ||
        typeof checkpoint.mandatory !== 'boolean' ||
        typeof checkpoint.completed !== 'boolean' ||
        typeof checkpoint.evidence !== 'string' ||
        checkpoint.evidence.length > 2000
      )
        invalid('Checkpoint content or validation fields are invalid.');
      if (
        !checkpoint.checkpointIdentity ||
        !UUID.test(checkpoint.checkpointIdentity) ||
        identities.has(checkpoint.checkpointIdentity) ||
        local.has(checkpoint.id)
      )
        invalid('Checkpoint IDs and immutable identities must be unique.');
      identities.add(checkpoint.checkpointIdentity!);
      local.add(checkpoint.id);
      if (
        checkpoint.completed !== !!checkpoint.validatedAt ||
        (checkpoint.validatedAt && !checkpoint.firstValidatedAt)
      )
        invalid('Checkpoint validation history is inconsistent.');
    }
    const required = level.checkpoints.filter((checkpoint) => checkpoint.mandatory);
    if (
      level.status === RoadmapStatus.Completed &&
      (!level.completedAt ||
        !required.length ||
        (!level.needsRevalidation && required.some((checkpoint) => !checkpoint.completed)))
    )
      invalid('A completed level needs its required checkpoints and completion history.');
    if (
      level.needsRevalidation !== undefined &&
      (typeof level.needsRevalidation !== 'boolean' || level.status !== RoadmapStatus.Completed)
    )
      invalid('Revalidation applies only to historically completed levels.');
    if (
      level.validationUpdatedAt !== undefined &&
      (level.status !== RoadmapStatus.Completed ||
        !Number.isFinite(time(level.validationUpdatedAt)) ||
        time(level.validationUpdatedAt) < time(level.completedAt) ||
        time(level.validationUpdatedAt) > updated)
    )
      invalid('Historical validation update time is inconsistent.');
    if (level.needsRevalidation && !level.validationUpdatedAt)
      invalid('Revalidation needs its validation update time.');
    if (
      level.firstCheckpointValidatedAt !== undefined &&
      (!Number.isFinite(time(level.firstCheckpointValidatedAt)) ||
        time(level.firstCheckpointValidatedAt) < created ||
        time(level.firstCheckpointValidatedAt) > updated)
    )
      invalid('Historical first checkpoint validation is inconsistent.');
    if (level.status !== RoadmapStatus.Completed && level.completedAt)
      invalid('Only completed levels have a completion date.');
  }
  if (levels.length && !camp) invalid('Preparation Camp cannot be removed.');
  if (!levels.length && state.years.length) invalid('Set up Preparation Camp before adding years.');
  let unfinished = false,
    current = 0;
  if (camp?.status === RoadmapStatus.Current) current++;
  for (const level of orderedLevels(levels, state).filter((level) => level.phase === 'research')) {
    if (level.status === RoadmapStatus.Completed) {
      if (unfinished) invalid('Completed research levels must form a prefix.');
      continue;
    }
    const expected =
      !unfinished && camp?.status === RoadmapStatus.Completed
        ? RoadmapStatus.Current
        : RoadmapStatus.Locked;
    if (level.status !== expected)
      invalid('Only the next unfinished research level may be current.');
    unfinished = true;
    if (level.status === RoadmapStatus.Current) current++;
  }
  if (current > 1) invalid('At most one level may be current.');
}
