import { displayLevels, orderedLevels } from './flexible-roadmap';
import { ResearchWriteService } from '../../../../database/research-write.service';
import { WorkspacePermission } from '../../../workspaces/business/permissions';
import { missingResearchScope, requireResearchScope } from '../../../../database/research-scope';
import type { ResearchContext } from '../../../../database/research-scope';
import { RoadmapStatus } from '../../persistence/enums/roadmap.enums';
import { AchievementsService } from '../../../achievements/business/services/achievements.service';
import type { RoadmapResponse } from '../../api/dtos/roadmap-response.dto';
import { GoalsService } from '../../../goals/business/services/goals.service';
import { goalContribution } from '../../../goals/business/services/goal-progress';
import { RoadmapLevel } from '../../persistence/interfaces/roadmap.interface';

import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { ClientSession, Connection } from 'mongoose';
import { ApplicationClock } from '../../../../common/application-clock';
import { RoadmapRepository } from '../../persistence/repositories/roadmap.repository';
import { CheckpointUpdateDto } from '../../api/dtos/roadmap.dto';
@Injectable()
export class RoadmapService {
  constructor(
    private readonly repository: RoadmapRepository,
    private readonly clock: ApplicationClock,
    @InjectConnection() private readonly connection: Connection,
    private readonly goals: GoalsService,
    private readonly achievements: AchievementsService,
    private readonly writes: ResearchWriteService,
  ) {}
  async list(
    session?: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ): Promise<RoadmapResponse[]> {
    requireResearchScope(research);

    if (!session)
      return this.connection.transaction((tx) => this.list(tx, research), {
        readConcern: { level: 'snapshot' },
      });
    return this.withProgress(await this.repository.list(session, research), session, research);
  }
  async detail(
    number: number,
    session?: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ): Promise<RoadmapResponse> {
    requireResearchScope(research);

    if (!session)
      return this.connection.transaction((tx) => this.detail(number, tx, research), {
        readConcern: { level: 'snapshot' },
      });
    const result = (await this.list(session, research)).find(
      (level) => level.levelNumber === number,
    );
    if (!result) throw new NotFoundException('Research level not found.');
    return result;
  }
  private async withProgress(
    levels: RoadmapLevel[],
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ): Promise<RoadmapResponse[]> {
    requireResearchScope(research);

    const ids = [
      ...new Set(
        levels.flatMap((level) =>
          level.checkpoints.flatMap((checkpoint) => checkpoint.goalIds ?? []),
        ),
      ),
    ];
    const goals = ids.length ? await this.goals.byIds(ids, session, research) : [],
      byId = new Map(goals.map((goal) => [goal.id, goal]));
    return displayLevels(
      levels.map((level) => ({
        ...level,
        checkpoints: level.checkpoints.map((checkpoint) => {
          const goalIds = checkpoint.goalIds ?? [];
          const linkedGoals = goalIds.map((id) => {
            const goal = byId.get(id);
            if (!goal)
              throw new ConflictException(
                'A linked goal no longer exists. Correct the checkpoint links.',
              );
            return goal;
          });
          const percentage = linkedGoals.length
            ? Math.round(
                (100 * linkedGoals.reduce((sum, goal) => sum + goalContribution(goal), 0)) /
                  linkedGoals.length,
              )
            : null;
          return {
            ...checkpoint,
            goalIds,
            linkedGoals: linkedGoals.map((goal) => ({
              id: goal.id,
              title: goal.title,
              status: goal.status,
              completedAt: goal.completedAt,
              progress: goal.progress,
              contributionPercent: Math.round(100 * goalContribution(goal)),
            })),
            progress: {
              mode: goalIds.length ? ('linked' as const) : ('manual' as const),
              total: goalIds.length,
              percentage,
            },
          };
        }),
      })),
      await this.repository.state(session, research),
    );
  }
  private async record(
    number: number,
    session?: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    const level = await this.repository.find(number, session, research);
    if (!level) throw new NotFoundException('Research level not found.');
    return level;
  }
  checkpoint(
    number: number,
    id: string,
    input: CheckpointUpdateDto,
    research: ResearchContext = missingResearchScope(),
  ) {
    return this.writes.run(research, [WorkspacePermission.CHECKPOINT_VALIDATE], async (session) => {
      await this.repository.legacyOnly(session, research);
      return this.checkpointInside(number, id, input, session, research);
    });
  }
  async checkpointInside(
    number: number,
    id: string,
    input: CheckpointUpdateDto,
    session: ClientSession,
    research: ResearchContext,
  ) {
    const level = await this.record(number, session, research);
    if (![RoadmapStatus.Current, RoadmapStatus.Completed].includes(level.status))
      throw new ConflictException(
        'Only the current or a historically completed level can change validation or evidence.',
      );
    const index = level.checkpoints.findIndex((checkpoint) => checkpoint.id === id);
    if (index < 0) throw new NotFoundException('Checkpoint not found.');
    const checkpoint = level.checkpoints[index],
      now = this.clock.now();
    const historical = level.status === RoadmapStatus.Completed;
    await this.repository.update(
      number,
      {
        ...(historical
          ? {
              needsRevalidation:
                !!level.needsRevalidation || (checkpoint.mandatory && !input.completed),
              validationUpdatedAt: now,
            }
          : {}),
        ['checkpoints.' + index + '.completed']: input.completed,
        ['checkpoints.' + index + '.validatedAt']: input.completed
          ? (checkpoint.validatedAt ?? now)
          : null,
        ['checkpoints.' + index + '.firstValidatedAt']: input.completed
          ? (checkpoint.firstValidatedAt ?? now)
          : checkpoint.firstValidatedAt,
        ...(input.evidence !== undefined
          ? { ['checkpoints.' + index + '.evidence']: input.evidence.trim() }
          : {}),
      },
      session,
      research,
    );
    if (!historical) await this.achievements.evaluateCurrent(session, research);
    return this.detail(number, session, research);
  }
  linkGoals(
    number: number,
    id: string,
    goalIds: string[],
    research: ResearchContext = missingResearchScope(),
  ) {
    return this.writes.run(research, [WorkspacePermission.ROADMAP_UPDATE], async (session) => {
      await this.repository.legacyOnly(session, research);
      return this.linkGoalsInside(number, id, goalIds, session, research, false);
    });
  }
  async linkGoalsInside(
    number: number,
    id: string,
    goalIds: string[],
    session: ClientSession,
    research: ResearchContext,
    future = true,
  ) {
    const level = await this.record(number, session, research);
    if (!future && level.status !== RoadmapStatus.Current)
      throw new ConflictException('This checkpoint is not available for goal linking.');
    const index = level.checkpoints.findIndex((checkpoint) => checkpoint.id === id);
    if (index < 0) throw new NotFoundException('Checkpoint not found.');
    if (
      !Array.isArray(goalIds) ||
      goalIds.length > 100 ||
      new Set(goalIds).size !== goalIds.length ||
      goalIds.some((id) => typeof id !== 'string' || !/^[a-f0-9]{24}$/.test(id))
    )
      throw new BadRequestException('Use up to 100 unique goal IDs.');
    if ((await this.goals.byIds(goalIds, session, research)).length !== goalIds.length)
      throw new BadRequestException('Every linked goal must exist in this workspace.');
    await this.repository.update(
      number,
      { ['checkpoints.' + index + '.goalIds']: goalIds },
      session,
      research,
    );
    return this.detail(number, session, research);
  }
  async editYearTitle(
    year: number,
    title: string,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    if (!Number.isInteger(year) || year < 1 || year > 3)
      throw new BadRequestException('Choose research year 1, 2 or 3.');
    return this.writes.run(research, [WorkspacePermission.ROADMAP_UPDATE], async (session) => {
      await this.repository.legacyOnly(session, research);
      const anchor = (year - 1) * 4 + 1;
      await this.record(anchor, session, research);
      await this.repository.update(anchor, { yearTitle: title.trim() }, session, research);
      return this.list(session, research);
    });
  }
  async edit(
    number: number,
    description?: string,
    title?: string,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    if (description === undefined && title === undefined)
      throw new BadRequestException('Provide a level title or description to update.');
    return this.writes.run(research, [WorkspacePermission.ROADMAP_UPDATE], async (session) => {
      await this.repository.legacyOnly(session, research);
      await this.record(number, session, research);
      await this.repository.update(
        number,
        {
          ...(description !== undefined ? { description: description.trim() } : {}),
          ...(title !== undefined ? { title: title.trim() } : {}),
        },
        session,
        research,
      );
      return this.detail(number, session, research);
    });
  }
  complete(number: number, research: ResearchContext = missingResearchScope()) {
    return this.writes.run(research, [WorkspacePermission.ROADMAP_UPDATE], async (session) => {
      await this.repository.legacyOnly(session, research);
      return this.completeInside(number, session, research);
    });
  }
  async completeInside(number: number, session: ClientSession, research: ResearchContext) {
    const level = await this.record(number, session, research);
    if (level.status === RoadmapStatus.Completed) return this.detail(number, session, research);
    const required = level.checkpoints.filter((checkpoint) => checkpoint.mandatory);
    if (
      level.status !== RoadmapStatus.Current ||
      !required.length ||
      required.some((checkpoint) => !checkpoint.completed)
    )
      throw new ConflictException(
        'Validate at least one required checkpoint and all required outcomes before completing this level.',
      );
    await this.repository.update(
      number,
      { status: RoadmapStatus.Completed, completedAt: this.clock.now() },
      session,
      research,
    );
    const rows = await this.repository.list(session, research),
      state = await this.repository.state(session, research);
    const next = orderedLevels(rows, state).find(
      (row) => row.levelNumber > 0 && row.status !== RoadmapStatus.Completed,
    );
    if (next) {
      if (next.status !== RoadmapStatus.Locked)
        throw new ConflictException('The next level must be locked.');
      await this.repository.update(
        next.levelNumber,
        { status: RoadmapStatus.Current },
        session,
        research,
      );
    }
    await this.achievements.evaluateCurrent(session, research);
    return this.detail(number, session, research);
  }
  historicalValidationChanges(level: RoadmapLevel, checkpoints: RoadmapLevel['checkpoints']) {
    if (
      level.status !== RoadmapStatus.Completed ||
      !checkpoints.some((cp) => cp.mandatory && !cp.completed)
    )
      return {};
    return { needsRevalidation: true, validationUpdatedAt: this.clock.now() };
  }
  async revalidateInside(number: number, session: ClientSession, research: ResearchContext) {
    const level = await this.record(number, session, research);
    if (level.status !== RoadmapStatus.Completed || !level.needsRevalidation)
      throw new ConflictException(
        'Only a completed level awaiting revalidation can be revalidated.',
      );
    const required = level.checkpoints.filter((cp) => cp.mandatory);
    if (!required.length || required.some((cp) => !cp.completed))
      throw new ConflictException(
        'Validate every required checkpoint before revalidating this level.',
      );
    await this.repository.update(
      number,
      { needsRevalidation: false, validationUpdatedAt: this.clock.now() },
      session,
      research,
    );
    return this.detail(number, session, research);
  }
}
