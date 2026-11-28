import { ConflictException, Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection, ClientSession } from 'mongoose';
import { applicationWrite, applicationRevision } from '../../../../database/application-write';
import { planningDigest } from '../../../weekly-plans/business/services/planning-rules';
import { GoalMigrationRepository } from '../../persistence/repositories/goal-migration.repository';
import { migrateObjectives } from './goal-migration';
@Injectable()
export class GoalMigrationService {
  constructor(
    @InjectConnection() private readonly connection: Connection,
    private readonly repository: GoalMigrationRepository,
  ) {}
  private async projection(session: ClientSession) {
    const inventory = await this.repository.inventory(session);
    const projection = migrateObjectives(inventory);
    return { inventory, projection, digest: planningDigest(inventory) };
  }
  preview() {
    return this.connection.transaction(
      async (session) => {
        const { inventory, projection, digest } = await this.projection(session);
        return {
          revision: await applicationRevision(this.connection, session),
          digest,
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
  confirm(input: { revision: number; digest: string }) {
    return applicationWrite(this.connection, async (session) => {
      const { projection, digest } = await this.projection(session);
      if (
        (await applicationRevision(this.connection, session)) !== input.revision + 1 ||
        digest !== input.digest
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
      await this.repository.apply(projection, session);
      return { migrated: true, report: projection.report };
    });
  }
}
