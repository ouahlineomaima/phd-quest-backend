import { BadRequestException } from '@nestjs/common';
import { OBJECT_ID, UUID } from './flexible-roadmap';
import { ISLAND_STYLES } from './island-style';
import { roadmapDate } from './roadmap-deadlines';
import type { IslandStyle } from './island-style';
export interface RoadmapCommand {
  type:
    | 'setup'
    | 'set-defense-target'
    | 'reorder-years'
    | 'reorder-levels'
    | 'move-level'
    | 'add-year'
    | 'rename-year'
    | 'delete-year'
    | 'add-level'
    | 'edit-level'
    | 'delete-level'
    | 'add-checkpoint'
    | 'edit-checkpoint'
    | 'edit-checkpoints'
    | 'revalidate-level'
    | 'delete-checkpoint'
    | 'link-goals'
    | 'validate-checkpoint'
    | 'save-evidence'
    | 'complete-level';
  yearId?: string;
  targetDate?: string | null;
  islandStyle?: IslandStyle;
  yearIds?: string[];
  levelIds?: string[];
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
  objectives?: string[];
  checkpoints?: {
    checkpointIdentity?: string;
    title: string;
    description: string;
    mandatory: boolean;
  }[];
  deleteCheckpointIds?: string[];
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
    'set-defense-target': ['targetDate'],
    'add-year': ['title', 'islandStyle'],
    'rename-year': ['yearId', 'title', 'islandStyle'],
    'reorder-years': ['yearIds'],
    'reorder-levels': ['yearId', 'levelIds'],
    'move-level': ['levelId', 'yearId'],
    'delete-year': ['yearId'],
    'add-level': ['yearId', 'title', 'description', 'activate', 'targetDate'],
    'edit-level': ['levelId', 'title', 'description', 'objectives', 'targetDate'],
    'edit-checkpoints': ['levelId', 'checkpoints', 'deleteCheckpointIds'],
    'revalidate-level': ['levelId', 'confirm'],
    'delete-level': ['levelId'],
    'add-checkpoint': ['levelId', 'title', 'description', 'mandatory'],
    'edit-checkpoint': ['levelId', 'checkpointIdentity', 'title', 'description', 'mandatory'],
    'delete-checkpoint': ['levelId', 'checkpointIdentity'],
    'link-goals': ['levelId', 'checkpointIdentity', 'goalIds'],
    'validate-checkpoint': ['levelId', 'checkpointIdentity', 'completed', 'evidence'],
    'save-evidence': ['levelId', 'checkpointIdentity', 'evidence'],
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
    'set-defense-target': ['targetDate'],
    'add-year': ['title'],
    'rename-year': ['yearId', 'title'],
    'reorder-years': ['yearIds'],
    'reorder-levels': ['yearId', 'levelIds'],
    'move-level': ['levelId', 'yearId'],
    'delete-year': ['yearId'],
    'add-level': ['yearId', 'title'],
    'edit-level': ['levelId', 'title'],
    'edit-checkpoints': ['levelId', 'checkpoints', 'deleteCheckpointIds'],
    'revalidate-level': ['levelId', 'confirm'],
    'delete-level': ['levelId'],
    'add-checkpoint': ['levelId', 'title', 'mandatory'],
    'edit-checkpoint': ['levelId', 'checkpointIdentity', 'title', 'description', 'mandatory'],
    'delete-checkpoint': ['levelId', 'checkpointIdentity'],
    'link-goals': ['levelId', 'checkpointIdentity', 'goalIds'],
    'validate-checkpoint': ['levelId', 'checkpointIdentity', 'completed'],
    'save-evidence': ['levelId', 'checkpointIdentity', 'evidence'],
    'complete-level': ['levelId', 'confirm'],
  };
  for (const field of required[command.type])
    if (row[field] === undefined) invalid('Missing ' + field + '.');
  if (row.targetDate !== undefined) command.targetDate = roadmapDate(row.targetDate);
  if (row.islandStyle !== undefined && !ISLAND_STYLES.includes(row.islandStyle as IslandStyle))
    invalid('Choose an available island style.');
  for (const field of ['yearIds', 'levelIds'] as const)
    if (row[field] !== undefined) {
      const values = row[field];
      const pattern = field === 'yearIds' ? UUID : OBJECT_ID;
      if (
        !Array.isArray(values) ||
        values.length > (field === 'yearIds' ? 20 : 200) ||
        new Set(values).size !== values.length ||
        values.some((value) => typeof value !== 'string' || !pattern.test(value))
      )
        invalid('Use unique stable ordering identities.');
    }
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
  if (row.objectives !== undefined) {
    if (
      !Array.isArray(row.objectives) ||
      row.objectives.length > 20 ||
      row.objectives.some(
        (value) => typeof value !== 'string' || !value.trim() || value.length > 300,
      )
    )
      invalid('Use up to 20 nonempty outcomes, at most 300 characters each.');
    command.objectives = (row.objectives as string[]).map((value) => value.trim());
  }
  if (command.type === 'edit-checkpoints') {
    if (!Array.isArray(row.checkpoints) || row.checkpoints.length > 100)
      invalid('Use at most 100 checkpoints.');
    command.checkpoints = (row.checkpoints as unknown[]).map((value) => {
      if (!value || typeof value !== 'object' || Array.isArray(value))
        invalid('Invalid checkpoint definition.');
      const cp = value as Record<string, unknown>;
      if (
        Object.keys(cp).some(
          (key) => !['checkpointIdentity', 'title', 'description', 'mandatory'].includes(key),
        )
      )
        invalid('Checkpoint history and associations cannot be supplied in this editor.');
      if (
        typeof cp.title !== 'string' ||
        !cp.title.trim() ||
        cp.title.length > 300 ||
        typeof cp.description !== 'string' ||
        cp.description.length > 3000 ||
        typeof cp.mandatory !== 'boolean'
      )
        invalid('Provide valid checkpoint title, description and required status.');
      if (
        cp.checkpointIdentity !== undefined &&
        (typeof cp.checkpointIdentity !== 'string' || !UUID.test(cp.checkpointIdentity))
      )
        invalid('Invalid checkpoint identity.');
      return {
        ...(cp.checkpointIdentity !== undefined
          ? { checkpointIdentity: cp.checkpointIdentity as string }
          : {}),
        title: (cp.title as string).trim(),
        description: (cp.description as string).trim(),
        mandatory: cp.mandatory as boolean,
      };
    });
    const identities = command.checkpoints.map((cp) => cp.checkpointIdentity).filter(Boolean);
    if (new Set(identities).size !== identities.length) invalid('Duplicate checkpoint identity.');
    if (
      !Array.isArray(row.deleteCheckpointIds) ||
      row.deleteCheckpointIds.length > 100 ||
      new Set(row.deleteCheckpointIds).size !== row.deleteCheckpointIds.length ||
      row.deleteCheckpointIds.some((value) => typeof value !== 'string' || !UUID.test(value))
    )
      invalid('Use unique checkpoint deletion identities.');
  }
  return command;
}
export const destructiveRoadmapCommand = (command: RoadmapCommand) =>
  ['delete-year', 'delete-level', 'delete-checkpoint'].includes(command.type) ||
  (command.type === 'edit-checkpoints' && !!command.deleteCheckpointIds?.length);
