import { RoadmapStatus } from '../../persistence/enums/roadmap.enums';
import type { RoadmapLevel } from '../../persistence/interfaces/roadmap.interface';
import type { RoadmapState } from '../../persistence/interfaces/roadmap-state.interface';
import type { RoadmapCommand } from './roadmap-command';
import { orderedLevels, roadmapConflict, validateTopology } from './flexible-roadmap';

export function orderRoadmap(levels: RoadmapLevel[], state: RoadmapState, command: RoadmapCommand) {
  const next = structuredClone(levels),
    topology = structuredClone(state);
  const permutation = (actual: string[], expected: string[]) => {
    if (
      actual.length !== expected.length ||
      new Set(actual).size !== actual.length ||
      actual.some((id) => !expected.includes(id))
    )
      roadmapConflict('The order changed. Refresh and try again.');
  };
  if (command.type === 'reorder-years') {
    permutation(
      command.yearIds!,
      state.years.map((year) => year.id),
    );
    topology.years = command.yearIds!.map((id, index) => ({
      ...state.years.find((year) => year.id === id)!,
      order: index + 1,
    }));
  } else if (command.type === 'reorder-levels') {
    if (!state.years.some((year) => year.id === command.yearId))
      roadmapConflict('The year no longer exists.');
    const members = next.filter((level) => level.yearId === command.yearId);
    permutation(
      command.levelIds!,
      members.map((level) => level.id!),
    );
    // Allocate unused positions: MongoDB enforces the year/order unique index
    // during each write, even inside the atomic workspace transaction.
    const offset = Math.max(0, ...members.map((level) => level.order!));
    for (const level of members) level.order = offset + command.levelIds!.indexOf(level.id!) + 1;
  } else if (command.type === 'move-level') {
    const level = next.find((level) => level.id === command.levelId);
    if (!level || level.phase === 'preparation' || level.status !== RoadmapStatus.Locked)
      roadmapConflict('Only future levels can move between years.');
    if (!topology.years.some((year) => year.id === command.yearId))
      roadmapConflict('The destination year no longer exists.');
    level.yearId = command.yearId;
    level.order =
      Math.max(
        0,
        ...next
          .filter((row) => row.id !== level.id && row.yearId === command.yearId)
          .map((row) => row.order!),
      ) + 1;
  } else roadmapConflict('Unsupported ordering action.');
  for (const level of next)
    if (level.phase === 'research')
      level.year = topology.years.find((year) => year.id === level.yearId)!.order;
  const protectedIds = (rows: RoadmapLevel[], structure: RoadmapState) =>
    orderedLevels(rows, structure)
      .filter((level) => level.status !== RoadmapStatus.Locked)
      .map((level) => level.id)
      .join('|');
  if (protectedIds(levels, state) !== protectedIds(next, topology))
    roadmapConflict('Completed and current levels must retain their journey sequence.');
  validateTopology(next, topology);
  return { levels: next, state: topology };
}
