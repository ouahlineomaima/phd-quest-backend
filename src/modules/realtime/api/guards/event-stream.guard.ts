import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { AuthSettings } from '../../../../auth/auth-settings';
import { authenticationClientIp } from '../../../../auth/production-transport';
import { SessionService } from '../../../auth/business/services/session.service';
import { AuthCookies } from '../../../auth/api/services/auth-cookies';
import { IDENTITY } from '../../../auth/api/decorators/auth-policy';
import { WORKSPACE_CONTEXT } from '../../../workspaces/api/contracts/workspace-context';
import type { WorkspaceRequest } from '../../../workspaces/api/contracts/workspace-context';
import { WorkspacesService } from '../../../workspaces/business/services/workspaces.service';
import { RealtimeRepository } from '../../persistence/repositories/realtime.repository';
@Injectable()
export class EventStreamGuard implements CanActivate {
  constructor(
    private readonly repository: RealtimeRepository,
    private readonly settings: AuthSettings,
    private readonly sessions: SessionService,
    private readonly cookies: AuthCookies,
    private readonly workspaces: WorkspacesService,
  ) {}
  async canActivate(context: ExecutionContext) {
    this.repository.requireEnabled();
    const request = context.switchToHttp().getRequest<WorkspaceRequest>();
    if (Object.keys(request.query).length)
      throw new BadRequestException('Stream audiences cannot be selected by the caller.');
    if (
      request.headers['sec-fetch-site'] === 'cross-site' ||
      (request.headers.origin && !this.settings.value.origins.includes(request.headers.origin))
    )
      throw new ForbiddenException('Use a trusted stream origin.');
    await this.repository.rate(
      'ip',
      authenticationClientIp(request, this.settings.value),
      this.settings.value.realtime.ipAttempts,
    );
    const { identity } = await this.sessions.resolve(this.cookies.read(request, 'session'), false);
    await this.repository.rate(
      'session',
      identity.sessionId,
      this.settings.value.realtime.sessionAttempts,
    );
    const workspace = await this.workspaces.resolve(identity);
    Object.defineProperty(request, IDENTITY, { value: identity });
    Object.defineProperty(request, WORKSPACE_CONTEXT, { value: workspace });
    return true;
  }
}
