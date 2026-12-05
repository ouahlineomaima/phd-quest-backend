import { ResearchPreviewService } from '../../../../database/research-preview.service';
import { ResearchWriteService } from '../../../../database/research-write.service';
import { WorkspacePermission } from '../../../workspaces/business/permissions';
import {
  missingResearchScope,
  requireResearchScope,
  researchFilter,
} from '../../../../database/research-scope';
import type { ResearchContext } from '../../../../database/research-scope';
import { RoadmapStatus } from '../../persistence/enums/roadmap.enums';
import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection } from 'mongoose';

import { RoadmapRepository } from '../../persistence/repositories/roadmap.repository';
import { ConfirmRoadmapDto } from '../../api/dtos/roadmap-import.dto';
import { importedLevels, validateRoadmapImport } from './roadmap-import-validation';
import { validateTopology } from './flexible-roadmap';
@Injectable()
export class RoadmapImportService {
  constructor(
    private readonly repository: RoadmapRepository,
    @InjectConnection() private readonly connection: Connection,
    private readonly writes: ResearchWriteService,
    private readonly previews: ResearchPreviewService,
  ) {}
  async preview(input: unknown, research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);

    const roadmap = await validateRoadmapImport(input);
    return this.connection.transaction(
      async (session) => {
        const levels = await this.repository.list(session, research),
          revision = await this.repository.revision(session, research);
        const linkedContexts = await this.connection.collection('goals').countDocuments(
          researchFilter(research, {
            $or: [
              { relatedRoadmapLevel: { $type: 'number' } },
              { relatedRoadmapLevelId: { $type: 'string' } },
            ],
          }),
          { session },
        );
        return {
          roadmap,
          digest: this.previews.proof('roadmap-import', research, roadmap, revision),
          revision,
          metadataPersisted: false,
          totals: {
            levels: roadmap.levels.length,
            objectives: roadmap.levels.reduce((sum, level) => sum + level.objectives.length, 0),
            checkpoints: roadmap.levels.reduce((sum, level) => sum + level.checkpoints.length, 0),
            requiredCheckpoints: roadmap.levels.reduce(
              (sum, level) => sum + level.checkpoints.filter((c) => c.required).length,
              0,
            ),
          },
          existing: {
            willReplace: levels.length > 0,
            levels: levels.length,
            completedLevels: levels.filter((level) => level.status === RoadmapStatus.Completed)
              .length,
            validatedCheckpoints: levels.reduce(
              (sum, level) => sum + level.checkpoints.filter((c) => c.completed).length,
              0,
            ),
            historicalCheckpointValidations: levels.reduce(
              (sum, level) => sum + level.checkpoints.filter((c) => !!c.firstValidatedAt).length,
              0,
            ),
          },
          resetsProgress: true,
          blockers: linkedContexts
            ? [
                'Remove chapter context from related goals before replacing the roadmap. Existing research relationships cannot be silently retargeted.',
              ]
            : [],
          preservesHistoricalAchievements: true,
        };
      },
      { readConcern: { level: 'snapshot' }, readPreference: 'primary' },
    );
  }
  async confirm(input: ConfirmRoadmapDto, research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);

    if (input.confirmation !== 'REPLACE ROADMAP')
      throw new BadRequestException('Type REPLACE ROADMAP to confirm replacement.');
    const roadmap = await validateRoadmapImport(input.roadmap);
    if (!this.previews.verify('roadmap-import', research, roadmap, input.revision, input.digest))
      throw new ConflictException(
        'The roadmap changed after preview. Validate it again before replacing.',
      );
    if (!Number.isSafeInteger(input.revision) || input.revision < 0)
      throw new BadRequestException('A valid preview revision is required.');
    return this.writes.run(
      research,
      [WorkspacePermission.ROADMAP_IMPORT],
      async (session) => {
        if ((await this.repository.revision(session, research)) !== input.revision + 1)
          throw new ConflictException(
            'Workspace data changed after preview, or this import already ran. Preview again before replacing the roadmap.',
          );
        if (
          await this.connection.collection('goals').countDocuments(
            researchFilter(research, {
              $or: [
                { relatedRoadmapLevel: { $type: 'number' } },
                { relatedRoadmapLevelId: { $type: 'string' } },
              ],
            }),
            { session },
          )
        )
          throw new ConflictException(
            'Related goal chapter contexts protect this roadmap. Detach them explicitly and preview again before replacement.',
          );
        await this.repository.replace(importedLevels(roadmap), session, research, roadmap);
        const levels = await this.repository.list(session, research),
          state = await this.repository.state(session, research);
        if (!state)
          throw new ConflictException(
            'Imported roadmap state is missing. No replacement was committed.',
          );
        validateTopology(levels, state);
        return {
          levels,
          metadata: {
            roadmapId: roadmap.roadmapId,
            title: roadmap.title,
            durationYears: roadmap.durationYears,
            persisted: false,
          },
        };
      },
      { maxCommitTimeMS: 10000 },
    );
  }
}
