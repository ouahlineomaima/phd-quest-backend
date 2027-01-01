import type { EstimationAccuracy, WorkloadForecast } from '../../api/dtos/workload.dto';

export interface WorkloadTask {
  estimatedMinutes?: number;
  actualMinutes?: number;
  status?: string;
}

export const validActual = (n: unknown): n is number =>
  typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= Number.MAX_SAFE_INTEGER;
export const validEstimate = (n: unknown): n is number => validActual(n) && n > 0 && n <= 1440;
const round = (n: number) => Math.round(n * 100) / 100;
export const estimatedPlanningBudget = (capacity: number, factor: number | null): number | null =>
  factor === null ? null : round(capacity / factor);

export function estimationAccuracy(
  totals: Pick<
    EstimationAccuracy,
    'eligibleTaskCount' | 'eligibleWeekCount' | 'estimatedMinutes' | 'actualMinutes'
  >,
): EstimationAccuracy {
  const sufficientData =
    totals.eligibleTaskCount >= 10 && totals.eligibleWeekCount >= 2 && totals.estimatedMinutes > 0;
  const factor = sufficientData ? totals.actualMinutes / totals.estimatedMinutes : null;
  return {
    ...totals,
    sufficientData,
    // Keep the unrounded factor for every downstream calculation.
    factor,
    deviationPercent: factor === null ? null : round((factor - 1) * 100),
  };
}

export function forecastWorkload(
  weekId: string,
  currentWeekId: string,
  tasks: readonly WorkloadTask[],
  capacityMinutes: number,
  estimation: EstimationAccuracy,
): WorkloadForecast {
  const period =
    weekId < currentWeekId ? 'historical' : weekId === currentWeekId ? 'ongoing' : 'future';
  const remaining = tasks.filter((t) => t.status !== 'completed');
  const relevant = period === 'ongoing' ? remaining : tasks;
  const missingEstimateCount = tasks.filter((t) => !validEstimate(t.estimatedMinutes)).length;
  const estimatedMinutes = tasks.reduce(
    (sum, t) => sum + (validEstimate(t.estimatedMinutes) ? t.estimatedMinutes : 0),
    0,
  );
  const actualMinutes = tasks.reduce(
    (sum, t) => sum + (validActual(t.actualMinutes) ? t.actualMinutes : 0),
    0,
  );
  const factor = estimation.factor;
  const unavailableReason =
    period === 'historical'
      ? 'historical'
      : !estimation.sufficientData || factor === null
        ? 'insufficient-history'
        : relevant.some((t) => !validEstimate(t.estimatedMinutes))
          ? 'missing-estimates'
          : null;
  const remainingCapacity = Math.max(0, capacityMinutes - actualMinutes);
  let forecast: number | null = null;
  let remainingForecast: number | null = null;
  let suggested: number | null = null;
  let reduction: number | null = null;
  if (unavailableReason === null && factor !== null) {
    remainingForecast = relevant.reduce((sum, t) => {
      const estimated = validEstimate(t.estimatedMinutes) ? t.estimatedMinutes : 0;
      return (
        sum +
        Math.max(
          0,
          estimated * factor -
            (period === 'ongoing' && validActual(t.actualMinutes) ? t.actualMinutes : 0),
        )
      );
    }, 0);
    forecast = period === 'future' ? estimatedMinutes * factor : actualMinutes + remainingForecast;
    suggested = (period === 'future' ? capacityMinutes : remainingCapacity) / factor;
    reduction =
      Math.max(0, remainingForecast - (period === 'future' ? capacityMinutes : remainingCapacity)) /
      factor;
  }
  const warnings: WorkloadForecast['warnings'] = [];
  if (period !== 'historical' && estimatedMinutes > capacityMinutes)
    warnings.push('ESTIMATED_OVER_CAPACITY');
  // Compare before rounding: an exact capacity boundary is never an overload.
  if (
    forecast !== null &&
    forecast - capacityMinutes > Number.EPSILON * Math.max(1, forecast, capacityMinutes) * 8
  )
    warnings.push('FORECAST_OVER_CAPACITY');
  return {
    weekId,
    period,
    capacityMinutes,
    estimatedMinutes,
    actualMinutes,
    missingEstimateCount,
    forecastMinutes: forecast === null ? null : round(forecast),
    remainingForecastMinutes: remainingForecast === null ? null : round(remainingForecast),
    remainingCapacityMinutes: remainingCapacity,
    suggestedEstimatedBudgetMinutes: suggested === null ? null : round(suggested),
    estimatedReductionMinutes: reduction === null ? null : round(reduction),
    unavailableReason,
    warnings,
  };
}
