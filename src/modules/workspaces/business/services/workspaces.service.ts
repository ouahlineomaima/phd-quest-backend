import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
  InternalServerErrorException,
  ConflictException,
} from '@nestjs/common';
import { ClientSession, Types } from 'mongoose';
import { UsersRepository } from '../../../users/persistence/repositories/users.repository';
import { UserStatus } from '../../../users/persistence/enums/user-status.enum';
import type { UserRecord } from '../../../users/persistence/interfaces/user.interface';
import type { AuthenticatedIdentity } from '../../../auth/api/contracts/auth-context';
import { WorkspacesRepository } from '../../persistence/repositories/workspaces.repository';
import {
  WorkspaceType,
  WorkspaceRole,
  WorkspaceMembershipStatus,
} from '../../persistence/enums/workspace.enums';
import type { WorkspaceRecord } from '../../persistence/interfaces/workspace.interface';
import type { WorkspaceContext } from '../../api/contracts/workspace-context';
import { permissionsFor } from '../permissions';
export function workspaceDenied(): never {
  throw new ForbiddenException({
    code: 'WORKSPACE_ACCESS_DENIED',
    message: 'Your personal workspace is unavailable. No authorization records were changed.',
  });
}
function eligible(user: UserRecord | null): asserts user is UserRecord {
  if (!user || user.status !== UserStatus.Active || !user.emailVerifiedAt)
    throw new UnauthorizedException({
      code: 'AUTH_REQUIRED',
      message: 'Sign in again to continue.',
    });
}
@Injectable()
export class WorkspacesService {
  constructor(
    private readonly repository: WorkspacesRepository,
    private readonly users: UsersRepository,
  ) {}
  async rename(
    identity: AuthenticatedIdentity,
    name: string,
    expected: string,
    session: ClientSession,
  ) {
    const context = await this.resolve(identity, session);
    if (
      !(await this.repository.fenceAuthorization(context.workspaceId, context.userId, session))
        .modifiedCount
    )
      workspaceDenied();
    const saved = await this.repository.rename(
      context.workspaceId,
      context.userId,
      expected,
      name,
      session,
    );
    if (!saved)
      throw new ConflictException(
        'The workspace name changed. Reload the account page before saving again.',
      );
    return { ...context.workspace, name: saved.name };
  }
  async ensurePersonal(userId: Types.ObjectId, session: ClientSession) {
    if (!session?.inTransaction())
      throw new InternalServerErrorException(
        'Workspace provisioning requires an active transaction.',
      );
    const user = await this.users.byId(userId, session);
    eligible(user);
    // Same per-user fence as authentication: concurrent provisioners serialize/retry.
    if (!(await this.users.fence(user, session)))
      throw new UnauthorizedException({
        code: 'AUTH_REQUIRED',
        message: 'Sign in again to continue.',
      });
    const existing = await this.repository.personal(user._id, session);
    if (existing) {
      await this.authorized(existing, user._id, session);
      return existing;
    }
    if (await this.repository.hasMembership(user._id, session)) workspaceDenied();
    return this.repository.createPersonal(user._id, user.displayName + ' Workspace', session);
  }
  private async authorized(
    workspace: WorkspaceRecord,
    userId: Types.ObjectId,
    session?: ClientSession,
  ) {
    if (workspace.type !== WorkspaceType.PERSONAL || !workspace.createdBy.equals(userId))
      workspaceDenied();
    const related = await this.repository.relatedMemberships(workspace._id, userId, session),
      membership = related[0];
    if (
      related.length !== 1 ||
      !membership ||
      !membership.workspaceId.equals(workspace._id) ||
      !membership.userId.equals(userId) ||
      membership.role !== WorkspaceRole.OWNER ||
      membership.status !== WorkspaceMembershipStatus.ACTIVE
    )
      workspaceDenied();
    return membership;
  }
  async resolve(
    identity: AuthenticatedIdentity,
    session?: ClientSession,
  ): Promise<WorkspaceContext> {
    const user = await this.users.byId(identity.userId, session);
    eligible(user);
    if (user.credentialVersion !== identity.credentialVersion)
      throw new UnauthorizedException({
        code: 'AUTH_REQUIRED',
        message: 'Sign in again to continue.',
      });
    const workspace = await this.repository.personal(user._id, session);
    if (!workspace) workspaceDenied();
    const membership = await this.authorized(workspace, user._id, session);
    return Object.freeze({
      identity,
      userId: user._id.toString(),
      workspaceId: workspace._id.toString(),
      role: membership.role,
      permissions: permissionsFor(workspace.type, membership.role),
      workspace: Object.freeze({
        id: workspace._id.toString(),
        name: workspace.name,
        type: workspace.type,
        role: membership.role,
      }),
    });
  }
}
