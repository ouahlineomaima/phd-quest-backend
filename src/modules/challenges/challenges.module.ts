import { Module } from '@nestjs/common';
import { ResearchPersistenceModule } from '../../database/research-persistence.module';
import { WorkspacesModule } from '../workspaces/workspaces.module';
import { ChallengesController } from './api/controllers/challenges.controller';
import { ChallengesService } from './business/services/challenges.service';
import { ChallengesRepository } from './persistence/repositories/challenges.repository';
@Module({
  imports: [ResearchPersistenceModule, WorkspacesModule],
  controllers: [ChallengesController],
  providers: [ChallengesService, ChallengesRepository],
})
export class ChallengesModule {}
