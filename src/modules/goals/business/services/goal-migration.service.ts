import { ResearchPreviewService } from '../../../../database/research-preview.service';
import { ResearchWriteService } from '../../../../database/research-write.service';
import { WorkspacePermission } from '../../../workspaces/business/permissions';
import { missingResearchScope, requireResearchScope } from '../../../../database/research-scope';
import type { ResearchContext } from '../../../../database/research-scope';
import { ConflictException, Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection, ClientSession } from 'mongoose';
import { applicationRevision } from '../../../../database/application-write';
import { planningDigest } from '../../../weekly-plans/business/services/planning-rules';
import { GoalMigrationRepository } from '../../persistence/repositories/goal-migration.repository';
import { migrateObjectives } from './goal-migration';
@Injectable()
export class GoalMigrationService {
  constructor(
    @InjectConnection() private readonly connection: Connection,
    private readonly repository: GoalMigrationRepository,
    private readonly writes: ResearchWriteService,
    private readonly previews: ResearchPreviewService,
  ) {}
  private async projection(
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    const inventory = await this.repository.inventory(session, research);
    const projection = migrateObjectives(inventory);
    return { inventory, projection, digest: planningDigest(inventory) };
  }
  preview(research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);

    return this.connection.transaction(
      async (session) => {
        const { inventory, projection, digest } = await this.projection(session, research);
        const revision = await applicationRevision(this.connection, session, research);
        return {
          revision,
          digest: this.previews.proof('goal-migration', research, digest, revision),
          report: projection.report,
          before: { weeklyPlans: inventory.weeklyPlans.length, goals: inventory.goals.length },
          after: { weeklyPlans: projection.weeklyPlans.length, goals: projection.goals.length },
          expectedChangedCollections: ['weekly_plans', 'goals'],
          policy: 'preserve-source-and-history',
        };
      },
      { readConcern: { level: 'snapshot' } },
    );
  }
  confirm(
    input: { revision: number; digest: string },
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    return this.writes.run(research, [WorkspacePermission.GOAL_MIGRATE], async (session) => {
      const { projection, digest } = await this.projection(session, research);
      if (
        (await applicationRevision(this.connection, session, research)) !== input.revision + 1 ||
        !this.previews.verify('goal-migration', research, digest, input.revision, input.digest)
      )
        throw new ConflictException(
          'Migration inventory changed. Inspect a fresh preview before retrying.',
        );
      if (projection.report.conflicts.length)
        throw new ConflictException({
          code: 'MIGRATION_CONFLICT',
          message: 'Resolve the migration conflicts before changing research data.',
          details: projection.report.conflicts,
        });
      await this.repository.apply(projection, session, research);
      return { migrated: true, report: projection.report };
    });
  }
}
