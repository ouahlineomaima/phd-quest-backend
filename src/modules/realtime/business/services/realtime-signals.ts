import { Injectable } from '@nestjs/common';
import { EventEmitter } from 'node:events';
@Injectable()
export class RealtimeSignals {
  private readonly bus = new EventEmitter();
  wake(audience: string) {
    this.bus.emit('committed', audience);
  }
  listen(listener: (audience: string) => void) {
    this.bus.on('committed', listener);
    return () => {
      this.bus.off('committed', listener);
    };
  }
}
