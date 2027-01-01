/** Presentation evidence only. Eligibility and permanent unlocks remain in the service. */
export function achievementProgress(
  code: string,
  facts: {
    distinctTasks: number;
    plan: boolean;
    goal: boolean;
    checkpoint: boolean;
    level: boolean;
  },
  summary: {
    totalXp: number;
    earnedXp?: number;
    longestStreak: number;
    longestActiveStreak?: number;
  },
) {
  const values: Record<string, [number, number, string]> = {
    first_task: [facts.distinctTasks, 1, 'distinct tasks'],
    hundred_xp: [summary.earnedXp ?? summary.totalXp, 100, 'XP earned'],
    seven_day_streak: [
      summary.longestActiveStreak ?? summary.longestStreak,
      7,
      'consecutive days (best)',
    ],
    first_plan: [Number(facts.plan), 1, 'saved plans'],
    ten_tasks: [facts.distinctTasks, 10, 'distinct tasks'],
    first_checkpoint: [Number(facts.checkpoint), 1, 'validated research checkpoints'],
    first_level: [Number(facts.level), 1, 'completed research levels'],
    first_goal: [Number(facts.goal), 1, 'validated goals'],
  };
  const value = values[code];
  if (!value) return null;
  const [actual, target, unit] = value;
  const current = Math.min(target, Math.max(0, actual));
  return { current, target, unit, percentage: Math.round((current / target) * 100) };
}
