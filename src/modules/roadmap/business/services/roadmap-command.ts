import { BadRequestException } from '@nestjs/common';
import { OBJECT_ID, UUID } from './flexible-roadmap';
export interface RoadmapCommand {
  type:
    | 'setup'
    | 'add-year'
    | 'rename-year'
    | 'delete-year'
    | 'add-level'
    | 'edit-level'
    | 'delete-level'
    | 'add-checkpoint'
    | 'edit-checkpoint'
    | 'delete-checkpoint'
    | 'link-goals'
    | 'validate-checkpoint'
    | 'complete-level';
  yearId?: string;
  levelId?: string;
  checkpointIdentity?: string;
  title?: string;
  description?: string;
  mandatory?: boolean;
  goalIds?: string[];
  completed?: boolean;
  evidence?: string;
  activate?: boolean;
  confirm?: boolean;
}
export function parseRoadmapCommand(input: unknown): RoadmapCommand {
  const invalid = (message: string): never => {
    throw new BadRequestException({ code: 'INVALID_ROADMAP_COMMAND', message });
  };
  if (!input || typeof input !== 'object' || Array.isArray(input))
    invalid('Provide a roadmap command.');
  const row = input as Record<string, unknown>;
  const fields: Record<string, string[]> = {
    setup: [],
    'add-year': ['title'],
    'rename-year': ['yearId', 'title'],
    'delete-year': ['yearId'],
    'add-level': ['yearId', 'title', 'description', 'activate'],
    'edit-level': ['levelId', 'title', 'description'],
    'delete-level': ['levelId'],
    'add-checkpoint': ['levelId', 'title', 'description', 'mandatory'],
    'edit-checkpoint': ['levelId', 'checkpointIdentity', 'title', 'description', 'mandatory'],
    'delete-checkpoint': ['levelId', 'checkpointIdentity'],
    'link-goals': ['levelId', 'checkpointIdentity', 'goalIds'],
    'validate-checkpoint': ['levelId', 'checkpointIdentity', 'completed', 'evidence'],
    'complete-level': ['levelId', 'confirm'],
  };
  if (
    typeof row.type !== 'string' ||
    !Object.hasOwn(fields, row.type) ||
    Object.keys(row).some((key) => key !== 'type' && !fields[row.type as string].includes(key))
  )
    invalid('Unknown roadmap operation or fields.');
  const command = { ...row } as unknown as RoadmapCommand;
  const required: Record<string, string[]> = {
    setup: [],
    'add-year': ['title'],
    'rename-year': ['yearId', 'title'],
    'delete-year': ['yearId'],
    'add-level': ['yearId', 'title'],
    'edit-level': ['levelId', 'title', 'description'],
    'delete-level': ['levelId'],
    'add-checkpoint': ['levelId', 'title', 'mandatory'],
    'edit-checkpoint': ['levelId', 'checkpointIdentity', 'title', 'description', 'mandatory'],
    'delete-checkpoint': ['levelId', 'checkpointIdentity'],
    'link-goals': ['levelId', 'checkpointIdentity', 'goalIds'],
    'validate-checkpoint': ['levelId', 'checkpointIdentity', 'completed'],
    'complete-level': ['levelId', 'confirm'],
  };
  for (const field of required[command.type])
    if (row[field] === undefined) invalid('Missing ' + field + '.');
  for (const field of ['yearId', 'checkpointIdentity'] as const)
    if (row[field] !== undefined && (typeof row[field] !== 'string' || !UUID.test(row[field])))
      invalid('Use a stable ' + field + '.');
  if (
    row.levelId !== undefined &&
    (typeof row.levelId !== 'string' || !OBJECT_ID.test(row.levelId))
  )
    invalid('Use a stable levelId.');
  for (const field of ['title', 'description', 'evidence'] as const)
    if (row[field] !== undefined) {
      const max =
        field === 'title'
          ? command.type.includes('checkpoint')
            ? 300
            : 160
          : field === 'evidence'
            ? 2000
            : 3000;
      if (
        typeof row[field] !== 'string' ||
        row[field].length > max ||
        (field === 'title' && !row[field].trim())
      )
        invalid('Provide valid ' + field + ' text (maximum ' + max + ' characters).');
      command[field] = (row[field] as string).trim();
    }
  for (const field of ['mandatory', 'completed', 'activate', 'confirm'] as const)
    if (row[field] !== undefined && typeof row[field] !== 'boolean')
      invalid(field + ' must be a boolean.');
  if (
    row.goalIds !== undefined &&
    (!Array.isArray(row.goalIds) ||
      row.goalIds.length > 100 ||
      new Set(row.goalIds).size !== row.goalIds.length ||
      row.goalIds.some((id) => typeof id !== 'string' || !OBJECT_ID.test(id)))
  )
    invalid('Use at most 100 unique goal IDs.');
  return command;
}
export const destructiveRoadmapCommand = (command: RoadmapCommand) =>
  ['delete-year', 'delete-level', 'delete-checkpoint'].includes(command.type);
