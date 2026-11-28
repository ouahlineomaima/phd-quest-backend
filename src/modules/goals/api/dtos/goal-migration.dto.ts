import { IsInt, Matches, Min } from 'class-validator';

export class ConfirmGoalMigrationDto {
  @IsInt()
  @Min(0)
  revision!: number;

  @Matches(/^[a-f0-9]{64}$/)
  digest!: string;
}
