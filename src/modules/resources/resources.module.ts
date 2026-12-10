import { Module } from '@nestjs/common';
import { ResearchPersistenceModule } from '../../database/research-persistence.module';
import { WorkspacesModule } from '../workspaces/workspaces.module';
import {
  ResourceCategoriesController,
  ResourcesController,
} from './api/controllers/resources.controller';
@Module({
  imports: [ResearchPersistenceModule, WorkspacesModule],
  controllers: [ResourceCategoriesController, ResourcesController],
})
export class ResourcesModule {}
