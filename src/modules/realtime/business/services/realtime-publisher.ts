import { Injectable } from '@nestjs/common';
import type { ClientSession } from 'mongoose';
import type { ResearchContext } from '../../../../database/research-scope';
import { afterConfirmedCommit, requireCommitScope } from '../../../../database/transaction-commit';
import { eventAudience, validateEvent } from '../../api/dtos/event.dto';
import type { EventInput } from '../../persistence/interfaces/realtime.interface';
import { RealtimeRepository } from '../../persistence/repositories/realtime.repository';
import { RealtimeSignals } from './realtime-signals';
@Injectable()
export class RealtimePublisher {
  constructor(
    private readonly repository: RealtimeRepository,
    private readonly signals: RealtimeSignals,
  ) {}
  async publish(session: ClientSession, context: ResearchContext, input: EventInput) {
    if (!this.repository.settings.value.realtime.enabled) return null;
    requireCommitScope(session);
    const audience = eventAudience(context);
    const row = await this.repository.append(session, audience, validateEvent(input));
    afterConfirmedCommit(session, 'realtime:' + audience.key, () =>
      this.signals.wake(audience.key),
    );
    return row._id;
  }
}
