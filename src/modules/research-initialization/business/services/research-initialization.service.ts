import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection } from 'mongoose';
import type { ClientSession } from 'mongoose';
import { ApplicationClock } from '../../../../common/application-clock';
import { ResourcesService } from '../../../resources/business/services/resources.service';
import { ResearchWriteService } from '../../../../database/research-write.service';
import { missingResearchScope, requireResearchScope } from '../../../../database/research-scope';
import type { ResearchContext } from '../../../../database/research-scope';
import { WorkspacePermission } from '../../../workspaces/business/permissions';
import { RoadmapRepository } from '../../../roadmap/persistence/repositories/roadmap.repository';
import { AchievementsRepository } from '../../../achievements/persistence/repositories/achievements.repository';
import { ResearchSkillsService } from '../../../research-skills/business/services/research-skills.service';
import { ResearchInitializationRepository } from '../../persistence/repositories/research-initialization.repository';

export const INITIALIZATION_PERMISSIONS = [
  WorkspacePermission.ROADMAP_UPDATE,
  WorkspacePermission.SKILL_INITIALIZE,
  WorkspacePermission.ACHIEVEMENT_EVALUATE,
  WorkspacePermission.RESOURCE_MANAGE,
] as const;
@Injectable()
export class ResearchInitializationService {
  constructor(
    @InjectConnection() private readonly connection: Connection,
    private readonly repository: ResearchInitializationRepository,
    private readonly writes: ResearchWriteService,
    private readonly roadmap: RoadmapRepository,
    private readonly skills: ResearchSkillsService,
    private readonly achievements: AchievementsRepository,
    private readonly clock: ApplicationClock,
    private readonly resources: ResourcesService,
  ) {}
  private async view(session: ClientSession, context: ResearchContext) {
    const state = await this.repository.read(session, context);
    return {
      state: state
        ? state.source === 'restore'
          ? 'restored'
          : state.source === 'empty'
            ? 'empty'
            : 'initialized'
        : 'not_requested',
      templateVersion: state?.templateVersion ?? null,
      initializedAt: state?.initializedAt.toISOString() ?? null,
      canInitialize: !state || state.source === 'empty',
    };
  }
  status(context: ResearchContext = missingResearchScope()) {
    requireResearchScope(context);
    return this.connection.transaction((session) => this.view(session, context), {
      readConcern: { level: 'snapshot' },
    });
  }
  initialize(context: ResearchContext = missingResearchScope()) {
    requireResearchScope(context);
    return this.writes.run(context, INITIALIZATION_PERMISSIONS, async (session) => {
      const existing = await this.repository.read(session, context);
      if (existing && existing.source !== 'empty') return this.view(session, context);
      const at = this.clock.now();
      await this.roadmap.initialize(at, session, context);
      await this.skills.initializeInside(session, context);
      await this.achievements.initialize(at, session, context);
      await this.resources.initializeCategoriesInside(session, context);
      await this.repository.mark(at, 'explicit', session, context);
      return this.view(session, context);
    });
  }
  chooseEmpty(context: ResearchContext = missingResearchScope()) {
    requireResearchScope(context);
    return this.writes.run(context, INITIALIZATION_PERMISSIONS, async (session) => {
      if (!(await this.repository.read(session, context))) {
        if (!(await this.roadmap.list(session, context)).length)
          await this.roadmap.setState(
            { modelVersion: 2, years: [], nextLevelNumber: 1 },
            session,
            context,
          );
        await this.repository.mark(this.clock.now(), 'empty', session, context);
      }
      return this.view(session, context);
    });
  }
}
