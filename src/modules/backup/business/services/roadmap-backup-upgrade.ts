import { randomUUID } from 'node:crypto';
import { Types } from 'mongoose';
import type { LegacyBackupFile } from '../../persistence/interfaces/backup.interface';
import type { RoadmapLevel } from '../../../roadmap/persistence/interfaces/roadmap.interface';
import { preparationCamp } from '../../../roadmap/business/services/preparation-camp';
import {
  attachTopology,
  legacyTopology,
} from '../../../roadmap/business/services/flexible-roadmap';
import { RoadmapStatus } from '../../../roadmap/persistence/enums/roadmap.enums';
import { SkillSourceType } from '../../../research-skills/persistence/enums/skill.enums';

/** Explicit restore conversion only. Never changes a database on a read. */
export function upgradeRoadmapBackup(input: LegacyBackupFile): LegacyBackupFile {
  if (input.schemaVersion === 2) return input;
  const file = structuredClone(input);
  const rows = file.data.roadmapLevels;
  if (rows.length && !rows.some((level) => level.levelNumber === 0)) {
    rows.unshift({
      ...preparationCamp(),
      id: new Types.ObjectId().toString(),
      createdAt: file.exportedAt,
      updatedAt: file.exportedAt,
    });
    for (const level of rows)
      if (level.levelNumber > 0 && level.status === RoadmapStatus.Current)
        level.status = RoadmapStatus.Locked;
  }
  const state = legacyTopology(rows as unknown as RoadmapLevel[]);
  file.data.roadmapLevels = attachTopology(
    rows as unknown as RoadmapLevel[],
    state,
  ) as unknown as typeof rows;
  for (const level of file.data.roadmapLevels)
    for (const checkpoint of level.checkpoints) checkpoint.checkpointIdentity ??= randomUUID();
  for (const goal of file.data.goals)
    if (goal.relatedRoadmapLevel !== null)
      goal.relatedRoadmapLevelId = rows.find(
        (level) => level.levelNumber === goal.relatedRoadmapLevel,
      )!.id;
  // Unqualified historical checkpoint references remain unverified, exactly as before.
  const resolve = (alias: number, id: string, identity?: string) =>
    identity
      ? rows.find(
          (level) =>
            level.levelNumber === alias &&
            level.checkpoints.some((cp) => cp.id === id && cp.checkpointIdentity === identity),
        )?.id
      : undefined;
  for (const skill of file.data.researchSkills ?? [])
    for (const link of skill.associations)
      if (link.sourceType === SkillSourceType.RoadmapCheckpoint) {
        const [alias, id] = link.sourceId.split(':');
        const levelId = resolve(Number(alias), id, link.checkpointIdentity);
        if (levelId) link.levelId = levelId;
      }
  for (const meeting of file.data.supervisorMeetings ?? [])
    for (const ref of meeting.checkpointRefs) {
      const levelId = resolve(ref.levelNumber, ref.checkpointId, ref.checkpointIdentity);
      if (levelId) ref.levelId = levelId;
    }
  file.schemaVersion = 2;
  file.data.roadmapState = [{ ...state, id: new Types.ObjectId().toString() }];
  file.counts.roadmapState = 1;
  file.counts.roadmapLevels = file.data.roadmapLevels.length;
  return file;
}
