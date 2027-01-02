import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export class WeeklyReflectionsDto {
  @IsString() @MaxLength(2000) wentWell = '';
  @IsString() @MaxLength(2000) challenges = '';
  @IsString() @MaxLength(2000) learned = '';
  @IsString() @MaxLength(2000) estimates = '';
  @IsString() @MaxLength(2000) improvements = '';
}
export class WeeklyReviewCommandDto {
  @IsIn(['draft', 'complete', 'edit']) action!: 'draft' | 'complete' | 'edit';
  @IsInt() @Min(0) revision!: number;
  @IsObject()
  @ValidateNested()
  @Type(() => WeeklyReflectionsDto)
  reflections: WeeklyReflectionsDto = new WeeklyReflectionsDto();
  @IsOptional() @IsInt() @Min(1) @Max(5) satisfaction: number | null = null;
}
