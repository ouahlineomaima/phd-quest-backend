import { RoadmapStatus } from '../../../roadmap/persistence/enums/roadmap.enums';
import { TaskStatus } from '../../../weekly-plans/persistence/enums/task.enums';
import { FocusSessionsRepository } from '../../../focus-sessions/persistence/repositories/focus-sessions.repository';
import { SkillsRepository } from '../../../research-skills/persistence/repositories/skills.repository';
import { MeetingsRepository } from '../../../supervisor-meetings/persistence/repositories/meetings.repository';
import { missingResearchScope, requireResearchScope } from '../../../../database/research-scope';
import type { ResearchContext } from '../../../../database/research-scope';
import { GoalStatus } from '../../../goals/persistence/enums/goal.enums';
import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection } from 'mongoose';
import { ApplicationClock } from '../../../../common/application-clock';
import { GamificationService } from '../../../gamification/business/services/gamification.service';
import { RoadmapService } from '../../../roadmap/business/services/roadmap.service';
import { GoalsService } from '../../../goals/business/services/goals.service';
import { AchievementsService } from '../../../achievements/business/services/achievements.service';
import { weeklyProgress } from '../../../weekly-plans/business/services/weekly-progress';
import { DashboardRepository } from '../../persistence/repositories/dashboard.repository';
import { sundayWeek } from './sunday-week';
@Injectable()
export class DashboardService {
  constructor(
    private readonly repository: DashboardRepository,
    private readonly focus: FocusSessionsRepository,
    private readonly skills: SkillsRepository,
    private readonly meetings: MeetingsRepository,
    private readonly gamification: GamificationService,
    private readonly roadmap: RoadmapService,
    private readonly goals: GoalsService,
    private readonly achievements: AchievementsService,
    private readonly clock: ApplicationClock,
    @InjectConnection() private readonly connection: Connection,
  ) {}
  read(research: ResearchContext = missingResearchScope()) {
    requireResearchScope(research);

    const at = this.clock.now(),
      today = this.clock.dateAt(at),
      week = sundayWeek(today);
    return this.connection.transaction(
      async (session) => {
        const gamification = await this.gamification.summary(session, at, research);
        const achievements = await this.achievements.list(session, research);
        const levels = await this.roadmap.list(session, research),
          current = levels.find((l) => l.status === RoadmapStatus.Current) ?? null;
        const activeGoals = await this.goals.list(
          { status: GoalStatus.Active },
          session,
          5,
          research,
        );
        const activeCount = await this.goals.activeCount(session, research);
        const plan = await this.repository.currentPlan(week.weekId, session, research);
        const earnedXp = plan
          ? await this.gamification.earnedForWeek(week.weekId, session, research)
          : 0;
        const recentActivity = await this.repository.recentActivity(session, research);
        const focus = await this.focus.summary(
          this.clock.timezone,
          today,
          week.startDate,
          week.endDate,
          session,
          research,
        );
        const skills = await this.skills.summary(session, research);
        const meetings = await this.meetings.summary(at, today, session, research);
        const unlocked = achievements.filter((a) => a.unlockedAt !== null);
        return {
          asOf: at.toISOString(),
          timezone: this.clock.timezone,
          today,
          gamification,
          week: {
            weekId: week.weekId,
            startDate: week.startDate,
            endDate: week.endDate,
            baselineMinutes: 360,
            planId: plan ? plan._id.toString() : null,
            title: plan?.title ?? null,
            progress: plan ? weeklyProgress(plan, earnedXp) : null,
            plannedMinutes: plan?.tasks.reduce((sum, t) => sum + t.estimatedMinutes, 0) ?? 0,
            todayTasks: plan?.tasks.filter((t) => t.date === today) ?? [],
            days: week.dates.map((date) => {
              const tasks = plan?.tasks.filter((t) => t.date === date) ?? [];
              return {
                date,
                totalTasks: tasks.length,
                completedTasks: tasks.filter((t) => t.status === TaskStatus.Completed).length,
                plannedMinutes: tasks.reduce((sum, t) => sum + t.estimatedMinutes, 0),
                actualMinutes: tasks.reduce((sum, t) => sum + t.actualMinutes, 0),
              };
            }),
          },
          research: {
            current,
            completedLevels: levels.filter((l) => l.status === RoadmapStatus.Completed).length,
            totalLevels: levels.length,
            preparation: levels.find((l) => l.levelNumber === 0) ?? null,
            checkpointCompleted: current?.checkpoints.filter((c) => c.completed).length ?? 0,
            checkpointTotal: current?.checkpoints.length ?? 0,
          },
          goals: { activeCount, items: activeGoals },
          achievements: {
            total: achievements.length,
            unlocked: unlocked.length,
            recent: unlocked
              .sort((a, b) => b.unlockedAt!.getTime() - a.unlockedAt!.getTime())
              .slice(0, 3),
          },
          recentActivity,
          focus,
          skills,
          meetings,
        };
      },
      { readConcern: { level: 'snapshot' }, readPreference: 'primary' },
    );
  }
}
