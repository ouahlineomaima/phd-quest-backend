import { BadRequestException } from '@nestjs/common';
import { calendarOrdinal } from '../../../../common/calendar';

export function activityDate(value: string): string {
  if (
    typeof value !== 'string' ||
    calendarOrdinal(value) === null ||
    Number(value.slice(0, 4)) > 9998
  )
    throw new BadRequestException('Use a valid date-only value (YYYY-MM-DD), years 1900–9998.');
  return value;
}
export function activityDates(from: string, to: string): string[] {
  activityDate(from);
  activityDate(to);
  const count = calendarOrdinal(to)! - calendarOrdinal(from)! + 1;
  if (count < 1 || count > 366)
    throw new BadRequestException('Activity ranges must contain 1–366 inclusive days.');
  const first = Date.parse(from + 'T00:00:00Z');
  return Array.from({ length: count }, (_, i) =>
    new Date(first + i * 86400000).toISOString().slice(0, 10),
  );
}
export function nextDate(date: string): string {
  return new Date(Date.parse(date + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
}
// Calculate exact IANA date boundaries in Node, the same timezone authority as
// ApplicationClock. MongoDB timezone tables need not match Node's installed ICU.
export function dayBoundaries(dates: string[], timezone: string): Date[] {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    calendar: 'iso8601',
    numberingSystem: 'latn',
  });
  const localDate = (instant: number) => {
    const parts = formatter.formatToParts(new Date(instant));
    const part = (name: string) => parts.find((p) => p.type === name)!.value;
    return `${part('year')}-${part('month')}-${part('day')}`;
  };
  return [...dates, nextDate(dates[dates.length - 1])].map((date) => {
    const utc = Date.parse(date + 'T00:00:00Z');
    let low = utc - 2 * 86400000,
      high = utc + 2 * 86400000;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (localDate(middle) < date) low = middle + 1;
      else high = middle;
    }
    return new Date(low);
  });
}
