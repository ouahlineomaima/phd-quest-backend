import type { Response } from 'express';
import { REALTIME_LIMITS as L } from './realtime-settings';

// Uses Node's bounded writable buffer; no separate unbounded userland queue.
export class StreamWriter {
  private stalled?: ReturnType<typeof setTimeout>;
  private closed = false;
  peakBytes = 0;
  constructor(
    private readonly response: Response,
    private readonly failed: () => void,
  ) {}
  private readonly drained = () => {
    clearTimeout(this.stalled);
    this.stalled = undefined;
  };
  write(frame: string): boolean {
    if (this.closed || this.response.destroyed) return false;
    if (Buffer.byteLength(frame) > L.frameBytes || this.response.writableLength > L.queueBytes) {
      this.failed();
      return false;
    }
    try {
      const ready = this.response.write(frame);
      this.peakBytes = Math.max(this.peakBytes, this.response.writableLength);
      if (this.response.writableLength > L.queueBytes + L.frameBytes) {
        this.failed();
        return false;
      }
      if (!ready && !this.stalled) {
        this.stalled = setTimeout(this.failed, L.drainMs);
        this.stalled.unref();
        this.response.once('drain', this.drained);
      }
      return true;
    } catch {
      this.failed();
      return false;
    }
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.stalled);
    this.response.off('drain', this.drained);
  }
}
