import { Injectable } from '@nestjs/common';
import type { CallHandler, ExecutionContext, NestInterceptor } from '@nestjs/common';
import type { Response } from 'express';
import { IDENTITY } from '../decorators/auth-policy';
import { WORKSPACE_CONTEXT } from '../../../workspaces/api/contracts/workspace-context';
import type { WorkspaceRequest } from '../../../workspaces/api/contracts/workspace-context';

// Response metadata only. Client headers never select or grant ownership.
@Injectable()
export class ResponseContextInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler) {
    const request = context.switchToHttp().getRequest<WorkspaceRequest>();
    const response = context.switchToHttp().getResponse<Response>();
    const identity = request[IDENTITY],
      workspace = request[WORKSPACE_CONTEXT];
    if (identity) {
      response.setHeader('X-PhDQ-User', identity.userId);
      response.setHeader('X-PhDQ-Session', identity.sessionId);
    }
    if (workspace) response.setHeader('X-PhDQ-Workspace', workspace.workspaceId);
    return next.handle();
  }
}
