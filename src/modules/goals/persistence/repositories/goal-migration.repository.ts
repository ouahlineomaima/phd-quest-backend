import {
  missingResearchScope,
  requireResearchScope,
  researchFilter,
  researchFields,
  requireResearchTransaction,
} from '../../../../database/research-scope';
import type { ResearchContext } from '../../../../database/research-scope';
import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection, Types, ClientSession } from 'mongoose';
import { randomUUID } from 'node:crypto';
import type { BackupRecords } from '../../../backup/persistence/interfaces/backup.interface';
import { migrateObjectives } from '../../business/services/goal-migration';
@Injectable()
export class GoalMigrationRepository {
  constructor(@InjectConnection() private readonly connection: Connection) {}
  async inventory(session: ClientSession, research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);

    const rows = async (collection: string) =>
      (
        await this.connection
          .collection(collection)
          .find(researchFilter(research, {}), { session })
          .sort({ _id: 1 })
          .toArray()
      ).map(
        ({ _id, __v, editVersion, workspaceId: _workspaceId, userId: _userId, ...fields }) =>
          JSON.parse(JSON.stringify({ id: _id.toString(), ...fields })) as unknown,
      );
    const weeklyPlans = (await rows('weekly_plans')) as BackupRecords['weeklyPlans'][];
    const goals = (await rows('goals')) as BackupRecords['goals'][];
    return { weeklyPlans, goals };
  }
  async apply(
    projection: ReturnType<typeof migrateObjectives>,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);
    requireResearchTransaction(session);

    const goalIds = new Set(projection.report.mappings.map((mapping) => mapping.goalId));
    for (const goal of projection.goals)
      if (goalIds.has(goal.id)) {
        const existing = await this.connection
          .collection('goals')
          .findOne(researchFilter(research, { _id: new Types.ObjectId(goal.id) }), {
            session,
            projection: { _id: 1 },
          });
        if (existing)
          await this.connection
            .collection('goals')
            .updateOne(
              researchFilter(research, { _id: existing._id }),
              { $set: { migrationSources: goal.migrationSources } },
              { session },
            );
        else {
          const { id, ...fields } = goal;
          await this.connection.collection('goals').insertOne(
            researchFields(research, {
              ...fields,
              _id: new Types.ObjectId(id),
              createdAt: new Date(goal.createdAt),
              updatedAt: new Date(goal.updatedAt),
              completedAt: goal.completedAt ? new Date(goal.completedAt) : null,
              firstCompletedAt: goal.firstCompletedAt ? new Date(goal.firstCompletedAt) : null,
            }),
            { session },
          );
        }
      }
    for (const plan of projection.weeklyPlans) {
      const record = await this.connection
        .collection('weekly_plans')
        .findOne(researchFilter(research, { _id: new Types.ObjectId(plan.id) }), { session });
      if (
        record?.goalMigrationVersion === 1 &&
        JSON.stringify(record.objectiveGoalMappings) === JSON.stringify(plan.objectiveGoalMappings)
      )
        continue;
      await this.connection.collection('weekly_plans').updateOne(
        researchFilter(research, { _id: new Types.ObjectId(plan.id) }),
        {
          $set: {
            goalMigrationVersion: 1,
            objectiveGoalMappings: plan.objectiveGoalMappings,
            editVersion: randomUUID(),
          },
        },
        { session },
      );
    }
  }
}
