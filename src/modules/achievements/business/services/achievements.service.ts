import { ResearchWriteService } from '../../../../database/research-write.service';
import { WorkspacePermission } from '../../../workspaces/business/permissions';
import { missingResearchScope, requireResearchScope } from '../../../../database/research-scope';
import type { ResearchContext } from '../../../../database/research-scope';

import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { ClientSession, Connection } from 'mongoose';
import { ApplicationClock } from '../../../../common/application-clock';
import { GamificationService } from '../../../gamification/business/services/gamification.service';
import { GamificationSummaryDto } from '../../../gamification/api/dtos/gamification-summary.dto';
import { AchievementsRepository } from '../../persistence/repositories/achievements.repository';
import { achievementProgress } from './achievement-progress';
@Injectable()
export class AchievementsService {
  constructor(
    private readonly repository: AchievementsRepository,
    private readonly gamification: GamificationService,
    private readonly clock: ApplicationClock,
    @InjectConnection() private readonly connection: Connection,
    private readonly writes: ResearchWriteService,
  ) {}
  async evaluate(
    session: ClientSession,
    summary: GamificationSummaryDto,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    const facts = await this.repository.evidence(session, research);
    const conditions: Record<string, boolean> = {
      first_task: facts.distinctTasks >= 1,
      hundred_xp: (summary.earnedXp ?? summary.totalXp) >= 100,
      seven_day_streak: (summary.longestActiveStreak ?? summary.longestStreak) >= 7,
      first_plan: facts.plan,
      ten_tasks: facts.distinctTasks >= 10,
      first_checkpoint: facts.checkpoint,
      first_level: facts.level,
      first_goal: facts.goal,
    };
    const codes = Object.keys(conditions).filter((code) => conditions[code]);
    if (codes.length) await this.repository.unlock(codes, this.clock.now(), session, research);
    return this.list(session, research);
  }
  async list(session: ClientSession, research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);

    const records = await this.repository.list(session, research);
    return records.map((record) =>
      record.code === 'first_level'
        ? { ...record, description: 'Confirm completion of your first research level.' }
        : record,
    );
  }
  read(research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);

    return this.connection.transaction(
      async (session) => {
        const records = await this.list(session, research);
        if (records.every((record) => record.unlockedAt)) return records;
        const facts = await this.repository.evidence(session, research);
        const summary = await this.gamification.summary(session, undefined, research);
        return records.map((record) => ({
          ...record,
          ...(!record.unlockedAt
            ? { progress: achievementProgress(record.code, facts, summary) }
            : {}),
        }));
      },
      {
        readConcern: { level: 'snapshot' },
        readPreference: 'primary',
      },
    );
  }
  async evaluateCurrent(
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    return this.evaluate(
      session,
      await this.gamification.summary(session, undefined, research),
      research,
    );
  }
  refresh(research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);

    return this.writes.run(research, [WorkspacePermission.ACHIEVEMENT_EVALUATE], async (session) =>
      this.evaluate(
        session,
        await this.gamification.summary(session, undefined, research),
        research,
      ),
    );
  }
}
