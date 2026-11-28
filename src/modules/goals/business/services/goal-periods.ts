import { BadRequestException } from '@nestjs/common';
import { calendarOrdinal, calendarDates } from '../../../../common/calendar';
import { GoalType } from '../../persistence/enums/goal.enums';
export interface GoalPeriod {
  scope?: GoalType;
  weekId?: string | null;
  month?: string | null;
}
export interface GoalPromotion {
  scope: GoalType;
  month?: string;
}
export function goalScope(goal: GoalPeriod): GoalType {
  return goal.scope ?? GoalType.Research;
}
export function validateGoalPeriod(goal: GoalPeriod): void {
  const scope = goalScope(goal);
  if (scope === GoalType.Weekly) {
    const ordinal = goal.weekId ? calendarOrdinal(goal.weekId) : null;
    if (
      ordinal === null ||
      ordinal % 7 !== 0 ||
      !goal.weekId ||
      calendarOrdinal(calendarDates(goal.weekId)[6]) === null
    )
      throw new BadRequestException(
        'A Weekly Goal needs a real Sunday-start week (all seven days within supported years).',
      );
    if (goal.month != null)
      throw new BadRequestException('Weekly Goals use a week, not a calendar month.');
  } else if (scope === GoalType.Monthly) {
    if (!goal.month || !/^(?:19|[2-9][0-9])\d{2}-(?:0[1-9]|1[0-2])$/.test(goal.month))
      throw new BadRequestException('A Monthly Goal needs a calendar month in YYYY-MM format.');
    if (goal.weekId != null)
      throw new BadRequestException('Monthly Goals use a calendar month, not a week.');
  } else if (goal.scope !== undefined && (goal.weekId != null || goal.month != null))
    throw new BadRequestException(
      'Research Goals do not have a strict week or month. Use an optional target date instead.',
    );
}
export function goalContainsDate(goal: GoalPeriod, date: string): boolean {
  const scope = goalScope(goal);
  return (
    scope === GoalType.Research ||
    (scope === GoalType.Monthly
      ? date.slice(0, 7) === goal.month
      : !!goal.weekId && date >= goal.weekId && date <= calendarDates(goal.weekId)[6])
  );
}
export function eligiblePromotions(goal: GoalPeriod, dates: string[]): GoalPromotion[] {
  const scope = goalScope(goal);
  if (scope === GoalType.Research) return [];
  const options: GoalPromotion[] = [];
  // Boundary-spanning weeks have no unambiguous monthly interpretation. Research remains eligible.
  if (scope === GoalType.Weekly && goal.weekId) {
    const month = goal.weekId.slice(0, 7);
    if (
      calendarDates(goal.weekId)[6].slice(0, 7) === month &&
      dates.every((date) => date.slice(0, 7) === month)
    )
      options.push({ scope: GoalType.Monthly, month });
  }
  options.push({ scope: GoalType.Research });
  return options;
}
