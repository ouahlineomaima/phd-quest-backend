import { BadRequestException } from '@nestjs/common';
import { CHALLENGE_THRESHOLDS } from '../../../challenges/business/services/challenge-policy';
import type { CompetitionDto } from '../../../social/api/dtos/social.dto';
import type { Competition } from '../../../social/persistence/interfaces/social.interface';
export const COMPETITION_REWARD_VERSION = 'competition-rewards-v2' as const;
export const COMPETITION_MINIMUM = {
  tasks: CHALLENGE_THRESHOLDS.tasks[0],
  focus: CHALLENGE_THRESHOLDS.focus[0] * 3600,
  xp: CHALLENGE_THRESHOLDS.xp[0],
  streak: CHALLENGE_THRESHOLDS.days[0],
  goals: CHALLENGE_THRESHOLDS.goals[0],
};
export function competitionRewardRules(
  input: CompetitionDto,
  agreement?: Competition['rewardPolicy'],
) {
  const mode = input.mode ?? 'classic',
    allocations = input.rewards ?? [3, 2, 1],
    lastPlacePenalty =
      mode === 'high-stakes' &&
      (agreement ? (input.lastPlacePenalty ?? agreement.lastPlacePenalty) : true);
  if (
    allocations.length !== 3 ||
    allocations.some((n) => !Number.isInteger(n) || n < 0) ||
    allocations.reduce((a, b) => a + b, 0) > 6
  )
    throw new BadRequestException('Top-three rewards must be whole Freezes totalling at most six.');
  if (mode === 'classic' && input.lastPlacePenalty)
    throw new BadRequestException('Classic competitions have no penalty.');
  if (!agreement && mode === 'high-stakes' && input.lastPlacePenalty === false)
    throw new BadRequestException('High Stakes includes the one-Freeze last-place penalty.');
  if (mode === 'high-stakes' && input.acceptHighStakes !== true)
    throw new BadRequestException('Explicit High Stakes consent is required.');
  return {
    mode,
    rewardPolicy: {
      version: agreement?.version ?? COMPETITION_REWARD_VERSION,
      allocations,
      minimum: COMPETITION_MINIMUM[input.metric],
      lastPlacePenalty,
    },
  };
}
export function tiedReward(allocations: readonly number[], rank: number, tieSize: number) {
  return Math.floor(
    allocations.slice(rank - 1, rank - 1 + tieSize).reduce((a, b) => a + b, 0) / tieSize,
  );
}
