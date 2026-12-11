import { ForbiddenException, Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection } from 'mongoose';
import type { ClientSession, mongo } from 'mongoose';
import { SessionService } from '../modules/auth/business/services/session.service';
import { WorkspacesService } from '../modules/workspaces/business/services/workspaces.service';
import { WorkspacesRepository } from '../modules/workspaces/persistence/repositories/workspaces.repository';
import type { WorkspacePermission } from '../modules/workspaces/business/permissions';
import type { ResearchContext } from './research-scope';
import { requireResearchScope, requireResearchPermissions } from './research-scope';
import { applicationWrite } from './application-write';
import { fenceCompetitions } from '../modules/social/business/services/social-evidence';
@Injectable()
export class ResearchWriteService {
  constructor(
    @InjectConnection() private readonly connection: Connection,
    private readonly sessions: SessionService,
    private readonly workspaces: WorkspacesService,
    private readonly memberships: WorkspacesRepository,
  ) {}
  run<T>(
    context: ResearchContext,
    permissions: readonly WorkspacePermission[],
    work: (session: ClientSession) => Promise<T>,
    options: mongo.TransactionOptions = {},
  ) {
    requireResearchPermissions(context, permissions);
    return applicationWrite(
      this.connection,
      async (session) => {
        await fenceCompetitions(this.connection, context, session);
        return work(session);
      },
      options,
      context,
      async (session) => {
        requireResearchScope(context);
        await this.sessions.validateInside(context.identity, session);
        const current = await this.workspaces.resolve(context.identity, session);
        if (current.workspaceId !== context.workspaceId)
          throw new ForbiddenException('The research workspace is unavailable.');
        requireResearchPermissions(current, permissions);
        if (
          !(await this.memberships.fenceAuthorization(current.workspaceId, current.userId, session))
            .modifiedCount
        )
          throw new ForbiddenException('The research workspace is unavailable.');
      },
    );
  }
}
