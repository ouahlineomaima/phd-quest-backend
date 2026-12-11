import { Type } from 'class-transformer';
import { IsObject } from 'class-validator';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsIn,
  ValidateIf,
  IsString,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
const Optional = () => ValidateIf((_object, value) => value !== undefined);
export class ImportResourceDto {
  @Matches(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/) id!: string;
  @IsString() @MaxLength(240) @Matches(/\S/) title!: string;
  @IsString() @MaxLength(4096) url!: string;
  @IsString() @MaxLength(160) @Matches(/\S/) category!: string;
  @Optional() @IsString() @MaxLength(80) @Matches(/\S/) provider?: string;
  @Optional() @IsString() @MaxLength(5000) description?: string;
}
export class ImportTaskResourcesDto {
  @IsString() @MaxLength(100) taskId!: string;
  @IsArray()
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  resourceIds!: string[];
}
export class ImportGoalResourcesDto {
  @IsString() @MaxLength(100) goalId!: string;
  @IsArray()
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  resourceIds!: string[];
}
export class ImportResourceLinksDto {
  @Optional()
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => ImportTaskResourcesDto)
  tasks?: ImportTaskResourcesDto[];
  @Optional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => ImportGoalResourcesDto)
  goals?: ImportGoalResourcesDto[];
}
export class ResourceImportDto {
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => ImportResourceDto)
  resources!: ImportResourceDto[];
  @Optional()
  @IsObject()
  @ValidateNested()
  @Type(() => ImportResourceLinksDto)
  links?: ImportResourceLinksDto;
}
export class ImportCategoryResolutionDto {
  @IsString() @MaxLength(160) category!: string;
  @IsIn(['create', 'map', 'restore', 'reuse']) action!: 'create' | 'map' | 'restore' | 'reuse';
  @Optional() @Matches(/^[a-f0-9]{24}$/) categoryId?: string;
}
export class ImportArchivedResourceDto {
  @IsString() @MaxLength(64) resourceId!: string;
  @IsIn(['reuse', 'restore']) action!: 'reuse' | 'restore';
}
export class ImportGoalMappingDto {
  @IsString() @MaxLength(100) sourceId!: string;
  @Matches(/^[a-f0-9]{24}$/) goalId!: string;
}
export class ResourceImportResolutionsDto {
  @Optional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => ImportCategoryResolutionDto)
  categories?: ImportCategoryResolutionDto[];
  @Optional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => ImportArchivedResourceDto)
  archivedResources?: ImportArchivedResourceDto[];
  @Optional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => ImportGoalMappingDto)
  goals?: ImportGoalMappingDto[];
}
