import { BadRequestException, ConflictException, HttpException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { calendarOrdinal, calendarDates } from '../../../../common/calendar';
import type {
  WeeklyPlanRecord,
  WeeklyObjective,
} from '../../persistence/interfaces/weekly-plan.interface';

export const DEFAULT_WEEKLY_CAPACITY = 360;
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => {
    if (item && typeof item === 'object' && !Array.isArray(item))
      return Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b)));
    return item;
  });
}
export function planningDigest(value: unknown): string {
  return createHash('sha256').update(canonicalJson(value)).digest('hex');
}
export function weeklyPeriod(date: string) {
  const ordinal = calendarOrdinal(date);
  if (ordinal === null) throw new BadRequestException('Choose a real YYYY-MM-DD calendar date.');
  // Date-only Gregorian arithmetic. UTC is an arithmetic carrier, never a local instant.
  const value = new Date(date + 'T12:00:00.000Z');
  value.setUTCDate(value.getUTCDate() - (ordinal % 7));
  const startDate = value.toISOString().slice(0, 10);
  if (
    calendarOrdinal(startDate) === null ||
    !calendarDates(startDate)[6].match(/^(?:19|[2-9][0-9])\d{2}-/)
  )
    throw new BadRequestException('The whole weekly period must fall within years 1900–9999.');
  return { weekId: startDate, startDate, endDate: calendarDates(startDate)[6] };
}
export function suggestedXp(minutes: number): number {
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440)
    throw new BadRequestException('Estimated duration must be 1–1,440 whole minutes.');
  return minutes <= 15
    ? 2
    : minutes <= 30
      ? 5
      : minutes <= 45
        ? 8
        : minutes <= 60
          ? 10
          : minutes <= 90
            ? 15
            : 20 + 5 * Math.ceil(Math.max(0, minutes - 120) / 30);
}
export function objectiveDetails(
  plan: Pick<WeeklyPlanRecord, 'weekId' | 'objectives' | 'objectiveDetails'>,
): WeeklyObjective[] {
  return (
    plan.objectiveDetails?.map((item) => ({ ...item })) ??
    plan.objectives.map((title, index) => ({
      id: 'o-' + planningDigest([plan.weekId, index, title]).slice(0, 32),
      title,
      description: '',
      deliverable: '',
      goalId: null,
      validatedAt: null,
      firstValidatedAt: null,
    }))
  );
}
export function workload(plan: Pick<WeeklyPlanRecord, 'tasks' | 'capacityMinutes'>) {
  const capacityMinutes = plan.capacityMinutes ?? DEFAULT_WEEKLY_CAPACITY;
  const plannedMinutes = plan.tasks.reduce((sum, task) => sum + task.estimatedMinutes, 0);
  return {
    capacityMinutes,
    plannedMinutes,
    remainingMinutes: capacityMinutes - plannedMinutes,
    actualMinutes: plan.tasks.reduce((sum, task) => sum + task.actualMinutes, 0),
    overallocated: plannedMinutes > capacityMinutes,
    legacyCapacity: plan.capacityMinutes === undefined,
  };
}
export function planVersion(plan: WeeklyPlanRecord): string {
  return planningDigest(plan);
}
export function assertPlanVersion(plan: WeeklyPlanRecord, expected?: string) {
  if (!expected)
    throw new HttpException(
      { code: 'VERSION_REQUIRED', message: 'Reload the weekly plan before editing.' },
      428,
    );
  if (expected !== planVersion(plan))
    throw new ConflictException({
      code: 'STALE_RECORD',
      message:
        'This weekly plan changed. Your draft is retained; inspect the latest plan before retrying.',
    });
}
