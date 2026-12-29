import { Controller, Get, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { CurrentWorkspace } from '../../../workspaces/api/decorators/workspace.decorator';
import type { WorkspaceContext } from '../../../workspaces/api/contracts/workspace-context';
import { EventStreamGuard } from '../guards/event-stream.guard';
import { RealtimeGateway } from '../../business/services/realtime-gateway';
@Controller('events')
@UseGuards(EventStreamGuard)
export class EventsController {
  constructor(private readonly gateway: RealtimeGateway) {}
  @Get('stream')
  stream(
    @Req() request: Request,
    @Res() response: Response,
    @CurrentWorkspace() context: WorkspaceContext,
  ) {
    return this.gateway.connect(request, response, context);
  }
}
