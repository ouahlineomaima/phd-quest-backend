import { calendarOrdinal } from '../../../../common/calendar';
export function streaks(dates: string[], today: string, protectedDates: string[] = []) {
  const day = calendarOrdinal(today)!;
  const days = [
    ...new Set(
      dates.map(calendarOrdinal).filter((value): value is number => value !== null && value <= day),
    ),
  ].sort((a, b) => a - b);
  const protectedDays = new Set(
    protectedDates.map(calendarOrdinal).filter((v): v is number => v !== null && v < day),
  );
  const actual = new Set(days);
  const connected = [...new Set([...days, ...protectedDays])].sort((a, b) => a - b);
  let longestStreak = 0,
    run = 0,
    previous = -Infinity;
  for (const value of connected) {
    run = (value === previous + 1 ? run : 0) + (actual.has(value) ? 1 : 0);
    longestStreak = Math.max(longestStreak, run);
    previous = value;
  }
  const active = new Set(connected);
  let end = active.has(day) ? day : day - 1,
    currentStreak = 0;
  while (active.has(end)) {
    if (actual.has(end)) currentStreak++;
    end--;
  }
  return { currentStreak, longestStreak };
}
