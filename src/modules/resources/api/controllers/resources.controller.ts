import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../../../auth/api/guards/auth.guard';
import { AuthPolicy } from '../../../auth/api/decorators/auth-policy';
import { WorkspaceGuard } from '../../../workspaces/api/guards/workspace.guard';
import { WorkspacePermissionsGuard } from '../../../workspaces/api/guards/workspace-permissions.guard';
import {
  CurrentWorkspace,
  RequirePermissions,
} from '../../../workspaces/api/decorators/workspace.decorator';
import { WorkspacePermission as Permission } from '../../../workspaces/business/permissions';
import type { ResearchContext } from '../../../../database/research-scope';
import type { ResourceTarget } from '../../persistence/enums/resource.enums';
import { ResourcesService } from '../../business/services/resources.service';
import {
  CategoryQuery,
  CreateResourceDto,
  ResourceCategoryDto,
  ResourceCategoryOrderDto,
  ResourceConfirmationDto,
  ResourceDeleteDto,
  ResourceFieldsDto,
  ResourceLinksDto,
  ResourcePageQuery,
  ResourceLinksQuery,
  ResourceActivitiesQuery,
  ResourceQuery,
} from '../dtos/resource.dto';

@UseGuards(AuthGuard, WorkspaceGuard, WorkspacePermissionsGuard)
@Controller('resource-categories')
export class ResourceCategoriesController {
  constructor(private readonly service: ResourcesService) {}
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  @RequirePermissions(Permission.RESOURCE_READ)
  @Get()
  list(@Query() query: CategoryQuery, @CurrentWorkspace() context: ResearchContext) {
    return this.service.listCategories(query, context);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(Permission.RESOURCE_MANAGE)
  @Post('initialize')
  initialize(@CurrentWorkspace() context: ResearchContext) {
    return this.service.initializeCategories(context);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(Permission.RESOURCE_MANAGE)
  @Post('reorder')
  reorder(@Body() input: ResourceCategoryOrderDto, @CurrentWorkspace() context: ResearchContext) {
    return this.service.reorderCategories(input, context);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(Permission.RESOURCE_MANAGE)
  @Post()
  create(@Body() input: ResourceCategoryDto, @CurrentWorkspace() context: ResearchContext) {
    return this.service.createCategory(input, context);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(Permission.RESOURCE_MANAGE)
  @Patch(':id')
  edit(
    @Param('id') id: string,
    @Body() input: ResourceCategoryDto,
    @Headers('if-match') version: string | undefined,
    @CurrentWorkspace() context: ResearchContext,
  ) {
    return this.service.editCategory(id, input, version, context);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(Permission.RESOURCE_MANAGE)
  @Post(':id/archive')
  archive(
    @Param('id') id: string,
    @Headers('if-match') version: string | undefined,
    @CurrentWorkspace() context: ResearchContext,
  ) {
    return this.service.archiveCategory(id, true, version, context);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(Permission.RESOURCE_MANAGE)
  @Post(':id/restore')
  restore(
    @Param('id') id: string,
    @Headers('if-match') version: string | undefined,
    @CurrentWorkspace() context: ResearchContext,
  ) {
    return this.service.archiveCategory(id, false, version, context);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(Permission.RESOURCE_MANAGE)
  @Delete(':id')
  delete(
    @Param('id') id: string,
    @Body() input: ResourceConfirmationDto,
    @Headers('if-match') version: string | undefined,
    @CurrentWorkspace() context: ResearchContext,
  ) {
    return this.service.deleteCategory(id, input.confirmation, version, context);
  }
}
@UseGuards(AuthGuard, WorkspaceGuard, WorkspacePermissionsGuard)
@Controller('resources')
export class ResourcesController {
  constructor(private readonly service: ResourcesService) {}
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  @RequirePermissions(Permission.RESOURCE_READ)
  @Get('activities')
  activities(
    @Query() query: ResourceActivitiesQuery,
    @CurrentWorkspace() context: ResearchContext,
  ) {
    return this.service.activities(query, context);
  }
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  @RequirePermissions(Permission.RESOURCE_READ)
  @Get()
  list(@Query() query: ResourceQuery, @CurrentWorkspace() context: ResearchContext) {
    return this.service.list(query, context);
  }
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  @RequirePermissions(Permission.RESOURCE_READ)
  @Get('targets/:targetType/:targetRef')
  byTarget(
    @Param('targetType') targetType: ResourceTarget,
    @Param('targetRef') targetRef: string,
    @Query() query: ResourcePageQuery,
    @CurrentWorkspace() context: ResearchContext,
  ) {
    return this.service.byTarget({ targetType, targetRef }, query, context);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(Permission.RESOURCE_MANAGE)
  @Post()
  create(@Body() input: CreateResourceDto, @CurrentWorkspace() context: ResearchContext) {
    return this.service.create(input, context);
  }
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  @RequirePermissions(Permission.RESOURCE_READ)
  @Get(':id')
  detail(@Param('id') id: string, @CurrentWorkspace() context: ResearchContext) {
    return this.service.detail(id, context);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(Permission.RESOURCE_MANAGE)
  @Patch(':id')
  edit(
    @Param('id') id: string,
    @Body() input: ResourceFieldsDto,
    @Headers('if-match') version: string | undefined,
    @CurrentWorkspace() context: ResearchContext,
  ) {
    return this.service.edit(id, input, version, context);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(Permission.RESOURCE_MANAGE)
  @Post(':id/archive')
  archive(
    @Param('id') id: string,
    @Headers('if-match') version: string | undefined,
    @CurrentWorkspace() context: ResearchContext,
  ) {
    return this.service.archive(id, true, version, context);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(Permission.RESOURCE_MANAGE)
  @Post(':id/restore')
  restore(
    @Param('id') id: string,
    @Headers('if-match') version: string | undefined,
    @CurrentWorkspace() context: ResearchContext,
  ) {
    return this.service.archive(id, false, version, context);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(Permission.RESOURCE_MANAGE)
  @Post(':id/delete/preview')
  previewDelete(@Param('id') id: string, @CurrentWorkspace() context: ResearchContext) {
    return this.service.previewDelete(id, context);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(Permission.RESOURCE_MANAGE)
  @Delete(':id')
  delete(
    @Param('id') id: string,
    @Body() input: ResourceDeleteDto,
    @Headers('if-match') version: string | undefined,
    @CurrentWorkspace() context: ResearchContext,
  ) {
    return this.service.delete(id, input, version, context);
  }
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  @RequirePermissions(Permission.RESOURCE_READ)
  @Get(':id/links')
  links(
    @Param('id') id: string,
    @Query() query: ResourceLinksQuery,
    @CurrentWorkspace() context: ResearchContext,
  ) {
    return this.service.links(id, query, context);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(Permission.RESOURCE_MANAGE)
  @Post(':id/links')
  link(
    @Param('id') id: string,
    @Body() input: ResourceLinksDto,
    @CurrentWorkspace() context: ResearchContext,
  ) {
    return this.service.link(id, input, context);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(Permission.RESOURCE_MANAGE)
  @Delete(':id/links/:linkId')
  unlink(
    @Param('id') id: string,
    @Param('linkId') linkId: string,
    @CurrentWorkspace() context: ResearchContext,
  ) {
    return this.service.unlink(id, linkId, context);
  }
}
