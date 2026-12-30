import { Transform, Type } from 'class-transformer';
import { IsObject } from 'class-validator';
import { ResourceImportDto } from '../../../resources/api/dtos/resource-import.dto';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsIn,
  ArrayUnique,
  ValidateBy,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Priority } from '../../persistence/enums/task.enums';
import { TaskInput, WeeklyImportInput } from '../../persistence/interfaces/weekly-plan.interface';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const datePattern = /^(?:19|[2-9][0-9])[0-9]{2}-[0-9]{2}-[0-9]{2}$/;

export class ImportTaskDto implements TaskInput {
  @ValidateIf((_object, value) => value !== undefined)
  @IsArray()
  @ArrayMaxSize(100)
  @ArrayUnique()
  @Matches(/^[a-z0-9][a-z0-9_-]{0,63}$/, { each: true })
  goalRefs?: string[];
  @Transform(trim) @IsString() @Matches(/^[a-z0-9][a-z0-9_-]{0,63}$/) id!: string;
  @IsString() @Matches(datePattern) date!: string;
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(160) title!: string;
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trim)
  @IsString()
  @MaxLength(2000)
  description?: string;
  @IsInt() @Min(1) @Max(1440) estimatedMinutes!: number;
  @IsInt() @Min(0) @Max(1000) xpReward!: number;
  @IsEnum(Priority) priority!: Priority;
  @IsBoolean() isOptional!: boolean;
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(500) deliverable!: string;
}

export class ImportGoalDto {
  @IsString() @Matches(/^[a-z0-9][a-z0-9_-]{0,63}$/) id!: string;
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(300) title!: string;
}
export class ImportPlanDto implements WeeklyImportInput {
  @ValidateIf((_object, value) => value !== undefined)
  @ValidateNested()
  @Type(() => ResourceImportDto)
  @IsObject()
  resourceImport?: ResourceImportDto;
  @IsIn([1, 2])
  @ValidateBy({
    name: 'importVersionContract',
    validator: {
      validate: (_value, args) => {
        const input = args?.object as ImportPlanDto;
        switch (input.schemaVersion) {
          case 1:
            return (
              input.goals === undefined &&
              Array.isArray(input.tasks) &&
              input.tasks.every((task) => task?.goalRefs === undefined)
            );
          case 2:
            return input.objectives === undefined;
          default:
            return false;
        }
      },
      defaultMessage: () =>
        'Version 1 accepts objectives without goalRefs; version 2 accepts optional goals without objectives.',
    },
  })
  schemaVersion!: 1 | 2;
  @ValidateIf((_object, value) => value !== undefined)
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => ImportGoalDto)
  goals?: ImportGoalDto[];
  @IsString() @Matches(datePattern) weekId!: string;
  @IsString() @Matches(datePattern) startDate!: string;
  @IsString() @Matches(datePattern) endDate!: string;
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(160) title!: string;
  @Transform(({ value }: { value: unknown }) =>
    Array.isArray(value)
      ? value.map((item: unknown) => (typeof item === 'string' ? item.trim() : item))
      : value,
  )
  @ValidateIf(
    (object: ImportPlanDto) => object.schemaVersion === 1 || object.objectives !== undefined,
  )
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MinLength(1, { each: true })
  @MaxLength(300, { each: true })
  objectives?: string[];
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => ImportTaskDto)
  tasks!: ImportTaskDto[];
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trim)
  @IsString()
  @MaxLength(5000)
  notes?: string;
}
