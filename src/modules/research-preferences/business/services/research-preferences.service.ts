import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection } from 'mongoose';
import { ResearchWriteService } from '../../../../database/research-write.service';
import type { ResearchContext } from '../../../../database/research-scope';
import { ApplicationClock } from '../../../../common/application-clock';
import { CHALLENGE_READ } from '../../../challenges/business/services/challenges.service';
import { WorkspacePermission as P } from '../../../workspaces/business/permissions';
import { fenceRewardAccount } from '../../../challenges/business/services/reward-accounting';
import {
  localDay,
  nextSunday,
  preferenceKey,
  researchPreferences,
  personalStreakView,
} from '../../../daily-activity/business/services/personal-streak';
import type { ResearchPreferencesDto } from '../../api/dtos/research-preferences.dto';
import type { ResearchPreferences } from '../../../daily-activity/persistence/interfaces/streak-policy.interface';
@Injectable()
export class ResearchPreferencesService {
  constructor(
    @InjectConnection() private readonly connection: Connection,
    private readonly writes: ResearchWriteService,
    private readonly clock: ApplicationClock,
  ) {}
  get(context: ResearchContext) {
    return this.writes.run(
      context,
      CHALLENGE_READ,
      async (s) => {
        const p = await researchPreferences(this.connection, context, s),
          streak = await personalStreakView(
            this.connection,
            context,
            this.clock.now(),
            this.clock.timezone,
            s,
          );
        return {
          revision: p?.revision ?? 0,
          weeklyCapacityMinutes: p?.weeklyCapacityMinutes ?? 360,
          current: streak.policy,
          upcoming: p?.pending ?? null,
          timezone: this.clock.timezone,
          streak,
        };
      },
      { challengePresentation: false },
    );
  }
  save(input: ResearchPreferencesDto, context: ResearchContext) {
    if (
      !Number.isInteger(input.weeklyCapacityMinutes) ||
      input.weeklyCapacityMinutes < 0 ||
      input.weeklyCapacityMinutes > 10080 ||
      !Number.isInteger(input.restDays) ||
      input.restDays < 0 ||
      input.restDays > 3 ||
      !['daily', 'weekly'].includes(input.mode)
    )
      throw new BadRequestException('Check your research preferences.');
    return this.writes.run(context, [P.PLAN_UPDATE, ...CHALLENGE_READ], async (s) => {
      await fenceRewardAccount(this.connection, s, context, this.clock.now());
      const p = await researchPreferences(this.connection, context, s);
      if ((p?.revision ?? 0) !== input.revision)
        throw new ConflictException('Preferences changed. Reload before saving.');
      const current = await personalStreakView(
          this.connection,
          context,
          this.clock.now(),
          this.clock.timezone,
          s,
        ),
        revision = input.revision + 1;
      if (current.reconciliationPending)
        throw new ConflictException('Streak history is updating. Reload before saving.');
      const changed = current.mode !== input.mode || current.restDays !== input.restDays;
      const row: ResearchPreferences = {
        workspaceId: context.workspaceId,
        userId: context.userId,
        challengeId: 'preferences',
        sourceId: 'research',
        kind: 'research-preferences',
        revision,
        weeklyCapacityMinutes: input.weeklyCapacityMinutes,
        ...(changed
          ? {
              pending: {
                mode: input.mode,
                restDays: input.restDays,
                effectiveFrom: nextSunday(localDay(this.clock.now(), this.clock.timezone)),
                id:
                  'policy:' +
                  revision +
                  ':' +
                  nextSunday(localDay(this.clock.now(), this.clock.timezone)),
              },
            }
          : {}),
      };
      await this.connection
        .collection<ResearchPreferences>('personal_challenge_credits')
        .replaceOne(preferenceKey(context), row, { session: s, upsert: true });
      return { saved: true };
    });
  }
  cancel(revision: number, context: ResearchContext) {
    return this.writes.run(context, [P.PLAN_UPDATE, ...CHALLENGE_READ], async (s) => {
      await fenceRewardAccount(this.connection, s, context, this.clock.now());
      const p = await researchPreferences(this.connection, context, s);
      const streak = await personalStreakView(
        this.connection,
        context,
        this.clock.now(),
        this.clock.timezone,
        s,
      );
      if (streak.reconciliationPending)
        throw new ConflictException('Streak history is updating. Reload before cancelling.');
      if (!p?.pending || p.revision !== revision)
        throw new ConflictException('Upcoming preferences changed. Reload before cancelling.');
      await this.connection
        .collection('personal_challenge_credits')
        .updateOne(
          preferenceKey(context),
          { $unset: { pending: '' }, $inc: { revision: 1 } },
          { session: s },
        );
      return { cancelled: true };
    });
  }
}
