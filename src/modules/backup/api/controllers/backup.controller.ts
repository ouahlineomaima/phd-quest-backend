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
import { Body, Controller, Get, Post, Res } from '@nestjs/common';
import { BackupService } from '../../business/services/backup.service';
import { PreviewBackupDto, RestoreBackupDto } from '../dtos/backup.dto';
@UseGuards(AuthGuard, WorkspaceGuard, WorkspacePermissionsGuard)
@Controller('backup')
export class BackupController {
  constructor(private readonly backup: BackupService) {}
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'heavy_read' })
  @RequirePermissions(WorkspacePermission.BACKUP_EXPORT)
  @Get('export')
  async export(
    @Res({ passthrough: true }) response: { setHeader: (name: string, value: string) => void },
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    const file = await this.backup.export(research);
    response.setHeader(
      'Content-Disposition',
      `attachment; filename="phd-quest-backup-${file.exportedAt.slice(0, 10)}.json"`,
    );
    response.setHeader('Cache-Control', 'no-store');
    return file;
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'heavy_read' })
  @RequirePermissions(WorkspacePermission.BACKUP_RESTORE)
  @Post('preview')
  preview(
    @Body() input: PreviewBackupDto,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.backup.preview(input.backup, research);
  }
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'heavy_write' })
  @RequirePermissions(WorkspacePermission.BACKUP_RESTORE)
  @Post('import')
  restore(
    @Body() input: RestoreBackupDto,
    @CurrentWorkspace() research: ResearchContext = missingResearchScope(),
  ) {
    return this.backup.restore(input, research);
  }
}
