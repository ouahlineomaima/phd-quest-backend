import { ForbiddenException, Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection } from 'mongoose';
import type { ClientSession, mongo } from 'mongoose';
import { SessionService } from '../modules/auth/business/services/session.service';
import { WorkspacesService } from '../modules/workspaces/business/services/workspaces.service';
import { WorkspacesRepository } from '../modules/workspaces/persistence/repositories/workspaces.repository';
import type { WorkspacePermission } from '../modules/workspaces/business/permissions';
import type { ResearchContext } from './research-scope';
import { requireResearchScope, requireResearchPermissions } from './research-scope';
import { applicationWrite } from './application-write';
import { trackChallenges } from '../modules/challenges/business/services/challenge-tracking';
import { reconcileRewards } from '../modules/challenges/business/services/challenge-rewards';
import {
  settlePenaltyDebts,
  accountingSummary,
  grossEarnedXp,
  rewardAccountKey,
} from '../modules/challenges/business/services/reward-accounting';
import { playerProgress } from '../modules/gamification/business/services/player-level';
import type { RewardAccount } from '../modules/challenges/business/services/reward-accounting';
import { ApplicationClock } from '../common/application-clock';
import { fenceCompetitions } from '../modules/social/business/services/social-evidence';
import { AuthClock, AuthSettings } from '../auth/auth-settings';
import {
  noticeObservedWrite,
  researchNoticeState,
  publishResearchTransitions,
  streakMilestoneState,
  publishStreakMilestones,
} from '../modules/notifications/business/services/research-notifications';
@Injectable()
export class ResearchWriteService {
  constructor(
    @InjectConnection() private readonly connection: Connection,
    private readonly sessions: SessionService,
    private readonly workspaces: WorkspacesService,
    private readonly memberships: WorkspacesRepository,
    private readonly clock: AuthClock,
    private readonly settings: AuthSettings,
    private readonly calendar: ApplicationClock,
  ) {}
  run<T>(
    context: ResearchContext,
    permissions: readonly WorkspacePermission[],
    work: (session: ClientSession) => Promise<T>,
    options: mongo.TransactionOptions & { challengePresentation?: boolean } = {},
  ) {
    requireResearchPermissions(context, permissions);
    const { challengePresentation = true, ...transactionOptions } = options;
    return applicationWrite(
      this.connection,
      async (session) => {
        await fenceCompetitions(this.connection, context, session);
        const protection = await reconcileRewards(
          this.connection,
          session,
          context,
          this.clock.now(),
          this.calendar.timezone,
          this.settings.value.notifications,
        );
        const observe = noticeObservedWrite(permissions),
          now = this.clock.now();
        const before = observe
          ? await researchNoticeState(this.connection, session, context)
          : null;
        const streakBefore = permissions.includes('TASK_COMPLETE' as WorkspacePermission)
          ? await streakMilestoneState(
              this.connection,
              session,
              context,
              now,
              this.calendar.timezone,
            )
          : null;
        const result = await work(session);
        const finishedAt = this.clock.now();
        if (before)
          await publishResearchTransitions(
            this.connection,
            session,
            context,
            before,
            await researchNoticeState(this.connection, session, context),
            finishedAt,
            permissions,
            this.settings.value.notifications.pushEnabled,
            this.settings.value.notifications.emailEnabled,
          );
        if (streakBefore !== null)
          await publishStreakMilestones(
            this.connection,
            session,
            context,
            streakBefore,
            await streakMilestoneState(
              this.connection,
              session,
              context,
              finishedAt,
              this.calendar.timezone,
            ),
            finishedAt,
            this.settings.value.notifications.pushEnabled,
            this.settings.value.notifications.emailEnabled,
          );
        await trackChallenges(
          this.connection,
          session,
          context,
          finishedAt,
          permissions.includes('FOCUS_MANAGE' as WorkspacePermission)
            ? ['focus']
            : permissions.includes('FOCUS_APPLY' as WorkspacePermission)
              ? []
              : undefined,
          challengePresentation,
        );
        if (!protection.pending)
          await settlePenaltyDebts(this.connection, session, context, finishedAt);
        if (
          result &&
          typeof result === 'object' &&
          'gamification' in result &&
          result.gamification &&
          typeof result.gamification === 'object'
        ) {
          const accounting = await accountingSummary(
            this.connection,
            session,
            context,
            await grossEarnedXp(this.connection, session, context),
          );
          const account = await this.connection
            .collection<RewardAccount>('personal_challenge_credits')
            .findOne(rewardAccountKey(context), { session });
          Object.assign(result.gamification, playerProgress(accounting.progressionXp), accounting, {
            freezeBalance: account?.balance ?? 0,
          });
        }
        return result;
      },
      transactionOptions,
      context,
      async (session) => {
        await this.authorize(context, permissions, session);
      },
    );
  }
  /** Authorized research writes that must not reconcile or publish gamification. */
  runWithoutGamification<T>(
    context: ResearchContext,
    permissions: readonly WorkspacePermission[],
    work: (session: ClientSession) => Promise<T>,
  ) {
    requireResearchPermissions(context, permissions);
    return applicationWrite(this.connection, work, {}, context, (session) =>
      this.authorize(context, permissions, session),
    );
  }
  private async authorize(
    context: ResearchContext,
    permissions: readonly WorkspacePermission[],
    session: ClientSession,
  ) {
    requireResearchScope(context);
    await this.sessions.validateInside(context.identity, session);
    const current = await this.workspaces.resolve(context.identity, session);
    if (current.workspaceId !== context.workspaceId)
      throw new ForbiddenException('The research workspace is unavailable.');
    requireResearchPermissions(current, permissions);
    if (
      !(await this.memberships.fenceAuthorization(current.workspaceId, current.userId, session))
        .modifiedCount
    )
      throw new ForbiddenException('The research workspace is unavailable.');
  }
}
