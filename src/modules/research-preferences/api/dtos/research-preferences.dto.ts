import { IsIn, IsInt, Max, Min } from 'class-validator';
export class ResearchPreferencesDto {
  @IsInt() @Min(0) revision!: number;
  @IsInt() @Min(0) @Max(10080) weeklyCapacityMinutes!: number;
  @IsIn(['daily', 'weekly']) mode!: 'daily' | 'weekly';
  @IsInt() @Min(0) @Max(3) restDays!: number;
}
export class CancelStreakPreferenceDto {
  @IsInt() @Min(0) revision!: number;
}
