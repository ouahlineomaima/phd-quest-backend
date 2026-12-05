import { BadRequestException } from '@nestjs/common';
import { ROADMAP_LIMITS } from './flexible-roadmap';
import type { ImportedLevelDto } from '../../api/dtos/roadmap-import.dto';
export interface RoadmapImportPlan {
  schemaVersion: 1 | 2;
  roadmapId: string;
  title: string;
  durationYears: number;
  years?: { id: string; title: string }[];
  levels: (ImportedLevelDto & { phase?: 'preparation' | 'research'; yearId?: string | null })[];
}
export function validateRoadmapV2(input: unknown): RoadmapImportPlan {
  const fail = (message: string): never => {
    throw new BadRequestException({ code: 'INVALID_ROADMAP', message });
  };
  const object = (
    value: unknown,
    required: string[],
    optional: string[] = [],
  ): Record<string, unknown> => {
    if (!value || typeof value !== 'object' || Array.isArray(value))
      return fail('Expected a roadmap object.');
    const row = value as Record<string, unknown>;
    if (
      required.some((key) => !Object.hasOwn(row, key)) ||
      Object.keys(row).some((key) => !required.includes(key) && !optional.includes(key))
    )
      fail(
        'Missing or unsupported V2 import fields. Runtime identities and saved progress cannot be imported.',
      );
    return row;
  };
  const text = (value: unknown, max: number, blank = false): string =>
    typeof value === 'string' && value.length <= max && (blank || !!value.trim())
      ? value.trim()
      : fail('Invalid roadmap text.');
  const slug = (value: unknown): string => {
    const id = text(value, 100);
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id))
      fail('File-local identifiers must be lowercase hyphenated slugs.');
    return id;
  };
  const array = (value: unknown, max: number): unknown[] =>
    Array.isArray(value) && value.length <= max
      ? value
      : fail('Invalid roadmap collection or limit.');
  const file = object(
    input,
    ['schemaVersion', 'roadmapId', 'title', 'years', 'levels'],
    ['durationYears'],
  );
  if (file.schemaVersion !== 2) fail('Expected roadmap schemaVersion 2.');
  const years = array(file.years, ROADMAP_LIMITS.years).map((value) => {
    const year = object(value, ['id', 'title']);
    return { id: slug(year.id), title: text(year.title, 160) };
  });
  if (new Set(years.map((year) => year.id)).size !== years.length)
    fail('Duplicate file-local year IDs.');
  if (file.durationYears !== undefined && file.durationYears !== years.length)
    fail('Year count does not match the imported years.');
  let lastYear = -1;
  const levels = array(file.levels, ROADMAP_LIMITS.levels + 1).map((value, index) => {
    const row = object(
      value,
      ['phase', 'yearId', 'title', 'description', 'objectives', 'checkpoints'],
      ['levelNumber'],
    );
    if (row.levelNumber !== undefined && row.levelNumber !== index)
      fail('V2 file numbering must match its displayed order.');
    const preparation = row.phase === 'preparation';
    if (
      (index === 0) !== preparation ||
      (preparation && row.yearId !== null) ||
      (!preparation && (row.phase !== 'research' || !years.some((year) => year.id === row.yearId)))
    )
      fail(
        'Start with separate Preparation Camp, followed by research chapters in existing year order.',
      );
    const yearIndex = preparation ? -1 : years.findIndex((year) => year.id === row.yearId);
    if (yearIndex < lastYear) fail('Research chapters must follow declared year order.');
    lastYear = yearIndex;
    const checkpoints = array(row.checkpoints, 100).map((value) => {
      const cp = object(value, ['id', 'title', 'required'], ['description']);
      if (typeof cp.required !== 'boolean') fail('Checkpoint required must be true or false.');
      return {
        id: slug(cp.id),
        title: text(cp.title, 300),
        required: cp.required as boolean,
        ...(cp.description !== undefined ? { description: text(cp.description, 3000, true) } : {}),
      };
    });
    if (new Set(checkpoints.map((cp) => cp.id)).size !== checkpoints.length)
      fail('Duplicate checkpoint IDs in a chapter.');
    return {
      levelNumber: index,
      phase: preparation ? ('preparation' as const) : ('research' as const),
      yearId: preparation ? null : String(row.yearId),
      title: text(row.title, 160),
      description: text(row.description, 3000, true),
      objectives: array(row.objectives, 20).map((value) => text(value, 300)),
      checkpoints,
    };
  });
  if (!levels.length)
    fail(
      'A roadmap import needs Preparation Camp. Use an empty workspace rather than a replacement file to clear all data.',
    );
  return {
    schemaVersion: 2,
    roadmapId: slug(file.roadmapId),
    title: text(file.title, 160),
    durationYears: years.length,
    years,
    levels,
  };
}
