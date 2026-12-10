import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  ValidateIf,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  RESOURCE_COLORS,
  RESOURCE_ICONS,
  RESOURCE_TARGETS,
} from '../../persistence/enums/resource.enums';
import type { ResourceTarget } from '../../persistence/enums/resource.enums';
const Optional = () => ValidateIf((_object, value) => value !== undefined);
export class ResourcePageQuery {
  @Optional() @Type(() => Number) @IsInt() @Min(1) @Max(100000) page = 1;
  @Optional() @Type(() => Number) @IsInt() @Min(1) @Max(50) pageSize = 5;
}
export class CategoryQuery extends ResourcePageQuery {
  @Optional() @IsIn(['active', 'archived', 'all']) status: 'active' | 'archived' | 'all' = 'active';
}
export class ResourceLinksQuery extends ResourcePageQuery {
  @Optional() @IsIn(RESOURCE_TARGETS) targetType?: ResourceTarget;
}
export class ResourceActivitiesQuery extends ResourcePageQuery {
  @IsIn(RESOURCE_TARGETS) targetType!: ResourceTarget;
  @Matches(/^[a-f0-9]{24}$/) resourceId!: string;
  @Optional() @IsString() @MaxLength(160) search?: string;
}
export class ResourceQuery extends CategoryQuery {
  @Optional() @IsString() @MaxLength(160) search?: string;
  @Optional() @Matches(/^[a-f0-9]{24}$/) categoryId?: string;
  @Optional() @IsString() @MaxLength(80) provider?: string;
  @Optional() @IsIn(['updated', 'created', 'title']) sort: 'updated' | 'created' | 'title' =
    'updated';
}
export class ResourceCategoryDto {
  @IsString() @MaxLength(160) @Matches(/\S/) name!: string;
  @IsIn(RESOURCE_ICONS) icon!: string;
  @IsIn(RESOURCE_COLORS) color!: string;
}
export class ResourceTargetDto {
  @IsIn(RESOURCE_TARGETS) targetType!: ResourceTarget;
  @IsString() @MaxLength(100) targetRef!: string;
}
export class ResourceFieldsDto {
  @Matches(/^[a-f0-9]{24}$/) categoryId!: string;
  @IsString() @MaxLength(240) @Matches(/\S/) title!: string;
  @IsString() @MaxLength(4096) url!: string;
  @Optional() @IsString() @MaxLength(80) @Matches(/\S/) provider?: string;
  @Optional() @IsString() @MaxLength(5000) description?: string;
}
export class CreateResourceDto extends ResourceFieldsDto {
  @Optional() @IsBoolean() reuseExisting?: boolean;
  @Optional() @IsIn(['reuse', 'restore']) archivedResolution?: 'reuse' | 'restore';
  @Optional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => ResourceTargetDto)
  links?: ResourceTargetDto[];
}
export class ResourceLinksDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => ResourceTargetDto)
  links!: ResourceTargetDto[];
  @Optional() @IsBoolean() allowArchived?: boolean;
}
export class ResourceConfirmationDto {
  @IsString() confirmation!: string;
}
export class ResourceDeleteDto extends ResourceConfirmationDto {
  @IsInt() @Min(0) revision!: number;
  @Matches(/^[a-f0-9]{64}$/) digest!: string;
}
export class ResourceCategoryOrderDto {
  @IsArray()
  @ArrayMaxSize(200)
  @ArrayUnique()
  @Matches(/^[a-f0-9]{24}$/, { each: true })
  categoryIds!: string[];
  @IsInt() @Min(0) revision!: number;
}
