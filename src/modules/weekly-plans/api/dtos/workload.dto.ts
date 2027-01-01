export interface EstimationAccuracy {
  eligibleTaskCount: number;
  eligibleWeekCount: number;
  estimatedMinutes: number;
  actualMinutes: number;
  sufficientData: boolean;
  factor: number | null;
  deviationPercent: number | null;
}

export interface WeeklyWorkloadTrend {
  weekId: string;
  estimatedMinutes: number;
  actualMinutes: number;
  eligibleTaskCount: number;
  pairedEstimatedMinutes: number;
  pairedActualMinutes: number;
}

export interface WorkloadForecast {
  weekId: string;
  period: 'historical' | 'ongoing' | 'future';
  capacityMinutes: number;
  estimatedMinutes: number;
  actualMinutes: number;
  missingEstimateCount: number;
  forecastMinutes: number | null;
  remainingForecastMinutes: number | null;
  remainingCapacityMinutes: number;
  suggestedEstimatedBudgetMinutes: number | null;
  estimatedReductionMinutes: number | null;
  unavailableReason: 'historical' | 'insufficient-history' | 'missing-estimates' | null;
  warnings: ('ESTIMATED_OVER_CAPACITY' | 'FORECAST_OVER_CAPACITY')[];
}

export interface WorkloadAnalytics {
  estimatedPlanningBudgetMinutes: number | null;
  asOf: string;
  timezone: string;
  currentWeekId: string;
  from: string;
  to: string;
  estimation: EstimationAccuracy;
  trends: WeeklyWorkloadTrend[];
  plan: WorkloadForecast;
}
