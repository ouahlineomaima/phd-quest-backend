import { UseGuards } from '@nestjs/common';
import { AuthGuard } from '../../../auth/api/guards/auth.guard';
import { AuthPolicy } from '../../../auth/api/decorators/auth-policy';
import { WorkspaceGuard } from '../../../workspaces/api/guards/workspace.guard';
import { WorkspacePermissionsGuard } from '../../../workspaces/api/guards/workspace-permissions.guard';
import {
  RequirePermissions,
  CurrentWorkspace,
} from '../../../workspaces/api/decorators/workspace.decorator';
import { WorkspacePermission } from '../../../workspaces/business/permissions';
import { missingResearchScope } from '../../../../database/research-scope';
import type { ResearchContext } from '../../../../database/research-scope';
import { Body, Headers, Controller, Delete, Get, Param, Patch, Post } from '@nestjs/common';
import { ResearchSkillsService } from '../../business/services/research-skills.service';
import { CategoryDto, SkillDto, ProficiencyDto, EvidenceDto } from '../dtos/skill.dto';
import { EmptyReopenBodyPipe } from '../../../weekly-plans/api/dtos/task-progress.dto';
@UseGuards(AuthGuard, WorkspaceGuard, WorkspacePermissionsGuard)
@Controller('research-skills')
export class ResearchSkillsController {
  constructor(private readonly service: ResearchSkillsService) {}
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  @RequirePermissions(WorkspacePermission.SKILL_READ)
  @Get()
  list(@CurrentWorkspace() research: ResearchContext = missingResearchScope()) {
    return this.service.list(research);
  }
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  @RequirePermissions(WorkspacePermission.SKILL_READ)
  @Get('summary')
  summary(@CurrentWorkspace() research: ResearchContext = missingResearchScope()) {
    return this.service.summary(research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.SKILL_INITIALIZE)
  @Post('initialize')
  initialize(
    @Body(new EmptyReopenBodyPipe()) _body: unknown,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.service.initialize(research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.SKILL_UPDATE)
  @Post('categories')
  createCategory(
    @Body() input: CategoryDto,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.service.createCategory(input, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.SKILL_UPDATE)
  @Patch('categories/:id')
  editCategory(
    @Param('id') id: string,
    @Body() input: CategoryDto,
    @Headers('if-match') version?: string,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.service.editCategory(id, input, version, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.SKILL_UPDATE)
  @Patch('categories/:id/archive')
  archiveCategory(
    @Param('id') id: string,
    @Body(new EmptyReopenBodyPipe()) _body: unknown,
    @Headers('if-match') version?: string,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.service.archiveCategory(id, version, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.SKILL_UPDATE)
  @Post()
  create(
    @Body() input: SkillDto,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.service.create(input, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'session' })
  @RequirePermissions(WorkspacePermission.SKILL_READ)
  @Get(':id')
  detail(
    @Param('id') id: string,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.service.detail(id, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.SKILL_UPDATE)
  @Patch(':id')
  edit(
    @Param('id') id: string,
    @Body() input: SkillDto,
    @Headers('if-match') version?: string,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.service.edit(id, input, version, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.SKILL_UPDATE)
  @Patch(':id/archive')
  archive(
    @Param('id') id: string,
    @Body(new EmptyReopenBodyPipe()) _body: unknown,
    @Headers('if-match') version?: string,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.service.archive(id, version, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.SKILL_UPDATE)
  @Patch(':id/proficiency')
  proficiency(
    @Param('id') id: string,
    @Body() input: ProficiencyDto,
    @Headers('if-match') version?: string,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.service.proficiency(id, input, version, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.SKILL_UPDATE)
  @Post(':id/evidence')
  addEvidence(
    @Param('id') id: string,
    @Body() input: EvidenceDto,
    @Headers('if-match') version?: string,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.service.evidence(id, null, input, false, version, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.SKILL_UPDATE)
  @Patch(':id/evidence/:evidenceId')
  editEvidence(
    @Param('id') id: string,
    @Param('evidenceId') eid: string,
    @Body() input: EvidenceDto,
    @Headers('if-match') version?: string,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.service.evidence(id, eid, input, false, version, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  @RequirePermissions(WorkspacePermission.SKILL_UPDATE)
  @Delete(':id/evidence/:evidenceId')
  removeEvidence(
    @Param('id') id: string,
    @Param('evidenceId') eid: string,
    @Body(new EmptyReopenBodyPipe()) _body: unknown,
    @Headers('if-match') version?: string,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.service.evidence(id, eid, {}, true, version, research);
  }
}
