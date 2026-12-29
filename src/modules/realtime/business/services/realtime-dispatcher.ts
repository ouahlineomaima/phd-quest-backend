import { HttpException, Injectable } from '@nestjs/common';
import type { OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import type {
  EventAudience,
  RealtimeRecord,
} from '../../persistence/interfaces/realtime.interface';
import { RealtimeRepository } from '../../persistence/repositories/realtime.repository';
import { RealtimeSignals } from './realtime-signals';
import { REALTIME_LIMITS as L } from './realtime-settings';
export interface EventSubscriber {
  audience: EventAudience;
  epoch: string;
  cursor: number;
  event: (row: RealtimeRecord) => boolean;
  reset: (code: string) => void;
}
interface Group {
  audience: EventAudience;
  epoch: string;
  subscribers: Set<EventSubscriber>;
  reading: boolean;
}
@Injectable()
export class RealtimeDispatcher implements OnModuleInit, OnModuleDestroy {
  private readonly groups = new Map<string, Group>();
  private readonly pending = new Set<string>();
  private timer?: ReturnType<typeof setInterval>;
  private unlisten?: () => void;
  private active = 0;
  private peak = 0;
  private destroyed = false;
  constructor(
    private readonly repository: RealtimeRepository,
    private readonly signals: RealtimeSignals,
  ) {}
  onModuleInit() {
    if (this.repository.settings.value.realtime.enabled)
      this.unlisten = this.signals.listen((key) => this.enqueue(key));
  }
  subscribe(subscriber: EventSubscriber) {
    this.repository.requireEnabled();
    const key = subscriber.audience.key;
    let group = this.groups.get(key);
    if (group && group.epoch !== subscriber.epoch) {
      for (const item of [...group.subscribers]) item.reset('EVENT_REPLAY_GAP');
      group = undefined;
    }
    if (!group) {
      group = {
        audience: subscriber.audience,
        epoch: subscriber.epoch,
        subscribers: new Set(),
        reading: false,
      };
      this.groups.set(key, group);
    }
    group.subscribers.add(subscriber);
    if (!this.timer) {
      this.timer = setInterval(() => {
        for (const audience of this.groups.keys()) this.enqueue(audience);
      }, L.pollMs);
      this.timer.unref();
    }
    this.enqueue(key);
    return () => {
      group.subscribers.delete(subscriber);
      if (!group.subscribers.size && this.groups.get(key) === group) {
        this.groups.delete(key);
        this.pending.delete(key);
      }
      if (!this.groups.size) {
        clearInterval(this.timer);
        this.timer = undefined;
      }
    };
  }
  private enqueue(key: string) {
    if (this.destroyed || !this.groups.has(key)) return;
    this.pending.add(key);
    this.drain();
  }
  private drain() {
    if (this.destroyed) return;
    for (const key of this.pending) {
      if (this.active >= L.concurrentReads) break;
      const group = this.groups.get(key);
      if (group?.reading) continue;
      this.pending.delete(key);
      if (!group?.subscribers.size) continue;
      group.reading = true;
      this.active++;
      this.peak = Math.max(this.peak, this.active);
      void this.read(group).finally(() => {
        group.reading = false;
        this.active--;
        this.drain();
      });
    }
  }
  private async read(group: Group) {
    try {
      const after = Math.min(...[...group.subscribers].map((s) => s.cursor));
      const result = await this.repository.batch(group.audience, group.epoch, after);
      for (const row of result.rows)
        for (const subscriber of [...group.subscribers]) {
          if (row.sequence <= subscriber.cursor) continue;
          if (row.sequence !== subscriber.cursor + 1) {
            subscriber.reset('EVENT_REPLAY_GAP');
            continue;
          }
          if (subscriber.event(row)) subscriber.cursor = row.sequence;
        }
      if (
        group.subscribers.size &&
        Math.min(...[...group.subscribers].map((s) => s.cursor)) < result.head
      )
        this.pending.add(group.audience.key);
    } catch (error) {
      const code =
        error instanceof HttpException && error.getStatus() === 409
          ? 'EVENT_REPLAY_GAP'
          : 'EVENT_STREAM_UNAVAILABLE';
      for (const subscriber of [...group.subscribers]) subscriber.reset(code);
    }
  }
  diagnostics() {
    return {
      audiences: this.groups.size,
      subscribers: [...this.groups.values()].reduce((n, g) => n + g.subscribers.size, 0),
      polling: !!this.timer,
      concurrentReads: this.active,
      peakConcurrentReads: this.peak,
      pendingAudiences: this.pending.size,
      ...this.repository.counters,
    };
  }
  onModuleDestroy() {
    this.destroyed = true;
    this.unlisten?.();
    clearInterval(this.timer);
    this.timer = undefined;
    for (const group of this.groups.values())
      for (const subscriber of [...group.subscribers]) subscriber.reset('EVENT_SERVER_SHUTDOWN');
    this.groups.clear();
    this.pending.clear();
  }
}
