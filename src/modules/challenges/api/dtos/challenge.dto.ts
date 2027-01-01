import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNumber,
  IsPositive,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  CHALLENGE_METRICS,
  type ChallengeMetric,
} from '../../persistence/interfaces/challenge.interface';
export class ChallengeFieldsDto {
  @IsString() @Length(1, 160) title!: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string;
  @IsOptional() @IsString() @MaxLength(300) personalReward?: string;
  @IsIn(CHALLENGE_METRICS) metric!: ChallengeMetric;
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @IsPositive()
  @Max(10000)
  target?: number;
  @IsOptional() @IsIn(['simple', 'measurable']) manualMode?: 'simple' | 'measurable';
  @IsOptional() @IsString() @MaxLength(40) manualUnit?: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) startDate!: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) deadline!: string;
}
export class CreateChallengeDto extends ChallengeFieldsDto {
  @IsUUID() requestId!: string;
}
export class ManualChallengeProgressDto {
  @IsUUID() requestId!: string;
  @IsNumber({ allowNaN: false, allowInfinity: false }) @Min(0) @Max(10000) progress!: number;
}
export class ChallengePageQuery {
  @IsOptional() @IsIn(['active', 'history']) tab: 'active' | 'history' = 'active';
  @Type(() => Number) @IsInt() @Min(1) @Max(100000) page = 1;
  @Type(() => Number) @IsInt() @IsIn([5, 10, 20, 50]) pageSize = 10;
}
