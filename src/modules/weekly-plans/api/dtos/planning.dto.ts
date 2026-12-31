import { Type, Transform } from 'class-transformer';
import { IsObject } from 'class-validator';
import {
  IsArray,
  ArrayMaxSize,
  ArrayUnique,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
  ValidateIf,
} from 'class-validator';
import { CreateGoalDto } from '../../../goals/api/dtos/goal.dto';
import { GoalType } from '../../../goals/persistence/enums/goal.enums';
import { ImportPlanDto } from './import-plan.dto';
import { ResourceImportResolutionsDto } from '../../../resources/api/dtos/resource-import.dto';
const Optional = () => ValidateIf((_object, value) => value !== undefined);
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const date = /^\d{4}-\d{2}-\d{2}$/;
const localId = /^[a-z0-9][a-z0-9_-]{0,63}$/;
export class PlanningGoalDto extends CreateGoalDto {
  @Optional() @Matches(/^g-[a-f0-9]{32}$/) draftId?: string;
}
export class GoalResolutionDto {
  @Matches(/^[a-f0-9]{24}$/) goalId!: string;
  @IsIn(['promote', 'unlink']) action!: 'promote' | 'unlink';
  @Optional() @IsIn([GoalType.Monthly, GoalType.Research]) scope?: GoalType;
  @Optional() @Matches(/^\d{4}-\d{2}$/) month?: string;
}
export class PlanningTaskDto {
  @Optional() @IsString() @Matches(localId) id?: string;
  @Optional() @IsString() @Matches(date) date?: string;
  @Optional() @Transform(trim) @IsString() @MinLength(1) @MaxLength(160) title?: string;
  @Optional() @Transform(trim) @IsString() @MaxLength(2000) description?: string;
  @Optional() @IsInt() @Min(1) @Max(1440) estimatedMinutes?: number;
  @Optional() @IsInt() @Min(0) @Max(1000) xpReward?: number;
  @Optional() @IsIn(['low', 'medium', 'high']) priority?: 'low' | 'medium' | 'high';
  @Optional() @IsBoolean() isOptional?: boolean;
  @Optional() @Transform(trim) @IsString() @MinLength(1) @MaxLength(500) deliverable?: string;
  @IsOptional() @IsString() @Matches(localId) objectiveId?: string | null;
  @Optional()
  @IsArray()
  @ArrayMaxSize(100)
  @ArrayUnique()
  @Matches(/^(?:[a-f0-9]{24}|g-[a-f0-9]{32})$/, { each: true })
  goalIds?: string[];
}
export class PlanningObjectiveDto {
  @Optional() @IsString() @Matches(localId) id?: string;
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(300) title!: string;
  @Optional() @Transform(trim) @IsString() @MaxLength(2000) description?: string;
  @Optional() @Transform(trim) @IsString() @MaxLength(500) deliverable?: string;
  @Optional() @IsIn(['independent', 'existing', 'create']) goalMode?:
    'independent' | 'existing' | 'create';
  @Optional() @IsString() @Matches(/^[a-f0-9]{24}$/i) goalId?: string;
  @Optional() @ValidateNested() @Type(() => CreateGoalDto) newGoal?: CreateGoalDto;
  @Optional()
  @IsArray()
  @ArrayMaxSize(200)
  @ArrayUnique()
  @Matches(localId, { each: true })
  goalTaskIds?: string[];
}
export class PlanningPlanDto {
  @Optional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => PlanningGoalDto)
  goals?: PlanningGoalDto[];
  @Optional() @Transform(trim) @IsString() @MinLength(1) @MaxLength(160) title?: string;
  @Optional() @Transform(trim) @IsString() @MaxLength(160) phase?: string;
  @Optional() @Transform(trim) @IsString() @MaxLength(300) theme?: string;
  @Optional() @Transform(trim) @IsString() @MaxLength(5000) notes?: string;
  @Optional() @IsInt() @Min(0) @Max(10080) capacityMinutes?: number;
  @Optional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => PlanningObjectiveDto)
  objectives?: PlanningObjectiveDto[];
  @Optional()
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => PlanningTaskDto)
  tasks?: PlanningTaskDto[];
}
export class EstimateAdjustmentDto {
  @IsString() @Matches(localId) taskId!: string;
  @IsInt() @Min(1) @Max(1440) estimatedMinutes!: number;
}
export class WorkloadAdjustmentDto {
  @IsString() @Matches(date) weekId!: string;
  @Optional() @IsString() @Matches(/^[a-f0-9]{64}$/) editVersion?: string;
  @Optional() @IsInt() @Min(0) @Max(10080) capacityMinutes?: number;
  @Optional()
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => EstimateAdjustmentDto)
  estimates?: EstimateAdjustmentDto[];
}
export class ImportResolutionDto {
  @IsString() @MaxLength(100) id!: string;
  @IsIn(['preserve', 'new']) action!: 'preserve' | 'new';
}
export class ImportGoalResolutionDto {
  @Matches(localId) sourceId!: string;
  @IsIn(['create', 'reuse', 'skip']) action!: 'create' | 'reuse' | 'skip';
  @Optional() @Matches(/^[a-f0-9]{24}$/) goalId?: string;
}
export class GoalCheckpointLinkDto {
  @Matches(/^[a-f0-9]{24}$/) levelId!: string;
  @IsUUID() checkpointIdentity!: string;
}
export class PlanningCommandDto {
  @Optional()
  @IsArray()
  @ArrayMaxSize(20100)
  @ValidateNested({ each: true })
  @Type(() => GoalCheckpointLinkDto)
  goalCheckpointLinks?: GoalCheckpointLinkDto[];
  @Optional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => ImportGoalResolutionDto)
  importGoalResolutions?: ImportGoalResolutionDto[];
  @Optional()
  @ValidateNested()
  @Type(() => ResourceImportResolutionsDto)
  @IsObject()
  resourceResolutions?: ResourceImportResolutionsDto;
  @Optional() @IsBoolean() requireNewWeek?: boolean;
  @Optional() @ValidateNested() @Type(() => PlanningGoalDto) goal?: PlanningGoalDto;
  @Optional() @Matches(/^[a-f0-9]{24}$/) goalId?: string;
  @Optional() @Matches(/^[a-f0-9]{64}$/) goalVersion?: string;
  @Optional() @IsIn(['complete', 'reopen', 'archive']) goalAction?:
    'complete' | 'reopen' | 'archive';
  @Optional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => GoalResolutionDto)
  goalResolutions?: GoalResolutionDto[];
  @IsUUID() requestId!: string;
  @IsIn([
    'create-plan',
    'edit-plan',
    'create-task',
    'edit-task',
    'duplicate-task',
    'move-task',
    'delete-task',
    'upsert-objective',
    'validate-objective',
    'reopen-objective',
    'delete-objective',
    'delete-plan',
    'workload',
    'import',
    'create-goal',
    'edit-goal',
    'goal-action',
  ])
  kind!: string;
  @Optional() @IsString() @Matches(/^[a-f0-9]{24}$/i) planId?: string;
  @Optional() @IsString() @Matches(/^[a-f0-9]{64}$/) editVersion?: string;
  @Optional() @IsString() @Matches(localId) taskId?: string;
  @Optional() @IsString() @Matches(localId) objectiveId?: string;
  @Optional() @IsString() @Matches(date) date?: string;
  @Optional() @ValidateNested() @Type(() => PlanningPlanDto) plan?: PlanningPlanDto;
  @Optional() @ValidateNested() @Type(() => PlanningTaskDto) task?: PlanningTaskDto;
  @Optional() @ValidateNested() @Type(() => PlanningObjectiveDto) objective?: PlanningObjectiveDto;
  @Optional()
  @IsArray()
  @ArrayMaxSize(2)
  @ValidateNested({ each: true })
  @Type(() => WorkloadAdjustmentDto)
  workload?: WorkloadAdjustmentDto[];
  @Optional() @ValidateNested() @Type(() => ImportPlanDto) importedPlan?: ImportPlanDto;
  @Optional() @IsIn(['merge', 'metadata']) importMode?: 'merge' | 'metadata';
  @Optional() @IsBoolean() updateMetadata?: boolean;
  @Optional()
  @IsArray()
  @ArrayMaxSize(220)
  @ValidateNested({ each: true })
  @Type(() => ImportResolutionDto)
  resolutions?: ImportResolutionDto[];
  @Optional() @IsString() @MaxLength(40) confirmation?: string;
}
export class ConfirmPlanningDto {
  @ValidateNested() @Type(() => PlanningCommandDto) command!: PlanningCommandDto;
  @IsInt() @Min(0) revision!: number;
  @IsString() @Matches(/^[a-f0-9]{64}$/) digest!: string;
}
