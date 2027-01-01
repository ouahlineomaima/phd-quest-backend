import { BadRequestException } from '@nestjs/common';
import type {
  ChallengeMetric,
  PersonalChallenge,
} from '../../persistence/interfaces/challenge.interface';
import {
  activityDates,
  dayBoundaries,
} from '../../../activity/business/services/activity-calendar';
export const CHALLENGE_POLICY_VERSION = 'personal-challenges-v1';
export function manualChallengeFields(
  input: {
    metric: ChallengeMetric;
    target?: number;
    manualMode?: 'simple' | 'measurable';
    manualUnit?: string;
  },
  prior?: PersonalChallenge,
) {
  const unit = input.manualUnit?.trim() ?? '';
  if (input.metric !== 'manual') {
    if (input.manualMode || unit)
      throw new BadRequestException('Manual tracking fields require a manual challenge.');
    validateChallengeTarget(input.metric, input.target!);
    return { target: input.target! };
  }
  if (input.manualMode === 'measurable') {
    if (!unit || unit.length > 40)
      throw new BadRequestException('Enter a custom unit for measurable progress.');
    validateChallengeTarget('manual', input.target!);
    return { target: input.target!, manualMode: 'measurable' as const, manualUnit: unit };
  }
  if (unit) throw new BadRequestException('Simple completion does not use a custom unit.');
  if (input.manualMode === 'simple') {
    if (input.target !== undefined)
      throw new BadRequestException('Simple completion does not use a numeric target.');
    if (prior?.metric === 'manual' && !prior.manualMode) return { target: prior.target };
    return { target: 1, manualMode: 'simple' as const, manualUnit: '' };
  }
  // Old clients/records remain explicit-completion, unitless challenges.
  const target = input.target ?? prior?.target ?? 1;
  validateChallengeTarget('manual', target);
  return { target };
}
export function challengeProgress(metric: ChallengeMetric, current: number, delta: number) {
  return metric === 'focus'
    ? Math.round(current * 3600000 + delta * 3600000) / 3600000
    : current + delta;
}
export const CHALLENGE_THRESHOLDS: Readonly<
  Record<Exclude<ChallengeMetric, 'manual'>, readonly number[]>
> = Object.freeze({
  tasks: [20, 50, 100],
  focus: [10, 25, 50],
  xp: [200, 500, 1000],
  days: [14, 30, 60],
  goals: [5, 12, 25],
  checkpoints: [3, 6, 12],
});
export const CHALLENGE_TEMPLATES = [
  { id: 'task-master', title: 'Task Master', metric: 'tasks', target: 20 },
  { id: 'deep-focus', title: 'Deep Focus', metric: 'focus', target: 10 },
  { id: 'xp-hunter', title: 'XP Hunter', metric: 'xp', target: 500 },
  { id: 'consistency-champion', title: 'Consistency Champion', metric: 'days', target: 30 },
  { id: 'goal-crusher', title: 'Goal Crusher', metric: 'goals', target: 5 },
  { id: 'research-milestones', title: 'Research Milestones', metric: 'checkpoints', target: 6 },
] as const;
export function challengeEligibility(metric: ChallengeMetric, target: number) {
  const thresholds = metric === 'manual' ? [] : CHALLENGE_THRESHOLDS[metric];
  const index = thresholds.filter((threshold) => target >= threshold).length;
  return {
    policyVersion: CHALLENGE_POLICY_VERSION,
    tier: (['personal', 'bronze', 'silver', 'gold'] as const)[index],
    prospectiveFreezes: index,
    nextThreshold: thresholds[index] ?? null,
  };
}
export function challengePeriod(start: string, deadline: string, timezone: string) {
  const dates = activityDates(start, deadline); // strict date-only and 366-day bound
  const boundaries = dayBoundaries(dates, timezone);
  return { startAt: boundaries[0], endAt: boundaries[boundaries.length - 1] };
}
export function challengeStatus(row: PersonalChallenge, at: Date) {
  if (row.status === 'completed' || row.status === 'cancelled') return row.status;
  return at >= row.endAt ? 'expired' : at < row.startAt ? 'upcoming' : 'active';
}
export function validateChallengeTarget(metric: ChallengeMetric, target: number) {
  if (
    !Number.isFinite(target) ||
    target <= 0 ||
    target > 10000 ||
    (metric !== 'focus' && metric !== 'manual' && !Number.isInteger(target))
  )
    throw new BadRequestException(
      'Choose a positive target up to 10,000 (whole units except Focus hours or manual progress).',
    );
}
