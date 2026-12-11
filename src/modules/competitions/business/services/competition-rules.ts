import { BadRequestException } from '@nestjs/common';
import { activityDate, dayBoundaries } from '../../../activity/business/services/activity-calendar';
import { calendarOrdinal } from '../../../../common/calendar';
import type { CompetitionDto } from '../../../social/api/dtos/social.dto';
export function competitionRules(input: CompetitionDto, timezone: string, now: Date) {
  try {
    new Intl.DateTimeFormat('en', { timeZone: timezone }).format(now);
  } catch {
    throw new BadRequestException('A valid creator IANA timezone is required.');
  }
  if (input.timezone !== timezone)
    throw new BadRequestException(
      'Use the creator account timezone; it is fixed for this competition.',
    );
  const first = activityDate(input.startDate),
    last = activityDate(input.endDate),
    days = calendarOrdinal(last)! - calendarOrdinal(first)! + 1;
  if (days < 1 || days > 90)
    throw new BadRequestException('Competitions last between one and ninety calendar days.');
  const startsAt = dayBoundaries([first], timezone)[0],
    endsAt = dayBoundaries([last], timezone)[1];
  if (startsAt <= now) throw new BadRequestException('Choose a future start date.');
  if (input.type === 'race' && (!Number.isSafeInteger(input.target) || input.target! <= 0))
    throw new BadRequestException('A target race requires a positive integer target.');
  if (input.type === 'challenge' && input.target !== undefined)
    throw new BadRequestException('A score challenge has no target.');
  return {
    title: input.title.trim(),
    description: input.description ?? '',
    type: input.type,
    metric: input.metric,
    target: input.type === 'race' ? input.target! : null,
    startDate: first,
    endDate: last,
    timezone,
    startsAt,
    endsAt,
  };
}
export function ranked<T extends { userId: string; score: number; eligible: boolean }>(
  rows: T[],
  competitive = true,
) {
  return rows
    .map((row) => ({
      ...row,
      rank:
        competitive && row.eligible
          ? 1 + rows.filter((other) => other.eligible && other.score > row.score).length
          : null,
    }))
    .sort(
      (a, b) =>
        Number(b.eligible) - Number(a.eligible) ||
        b.score - a.score ||
        a.userId.localeCompare(b.userId),
    );
}
