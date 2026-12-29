import { Module } from '@nestjs/common';
import { WorkspacesModule } from '../workspaces/workspaces.module';
import { RealtimeRepository } from './persistence/repositories/realtime.repository';
import { RealtimeSignals } from './business/services/realtime-signals';
import { RealtimePublisher } from './business/services/realtime-publisher';
import { RealtimeDispatcher } from './business/services/realtime-dispatcher';
import { RealtimeGateway } from './business/services/realtime-gateway';
import { EventStreamGuard } from './api/guards/event-stream.guard';
import { EventsController } from './api/controllers/events.controller';
@Module({
  imports: [WorkspacesModule],
  controllers: [EventsController],
  providers: [
    RealtimeRepository,
    RealtimeSignals,
    RealtimePublisher,
    RealtimeDispatcher,
    RealtimeGateway,
    EventStreamGuard,
  ],
  exports: [
    RealtimePublisher,
    RealtimeSignals,
    RealtimeRepository,
    RealtimeDispatcher,
    RealtimeGateway,
  ],
})
export class RealtimeModule {}
