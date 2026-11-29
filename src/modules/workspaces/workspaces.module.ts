import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { UsersModule } from '../users/users.module';
import {
  WORKSPACE_MODEL,
  MEMBERSHIP_MODEL,
  workspaceSchema,
  membershipSchema,
} from './persistence/models/workspace.model';
import { WorkspacesRepository } from './persistence/repositories/workspaces.repository';
import { WorkspacesService } from './business/services/workspaces.service';
import { WorkspaceGuard } from './api/guards/workspace.guard';
import { WorkspacePermissionsGuard } from './api/guards/workspace-permissions.guard';
import { WorkspacesController } from './api/controllers/workspaces.controller';
@Module({
  imports: [
    UsersModule,
    MongooseModule.forFeature([
      { name: WORKSPACE_MODEL, schema: workspaceSchema },
      { name: MEMBERSHIP_MODEL, schema: membershipSchema },
    ]),
  ],
  controllers: [WorkspacesController],
  providers: [WorkspacesRepository, WorkspacesService, WorkspaceGuard, WorkspacePermissionsGuard],
  exports: [WorkspacesRepository, WorkspacesService, WorkspaceGuard, WorkspacePermissionsGuard],
})
export class WorkspacesModule {}
