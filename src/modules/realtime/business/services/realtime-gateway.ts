import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { Subscription } from 'rxjs';
import { AuthClock } from '../../../../auth/auth-settings';
import type { ResearchContext } from '../../../../database/research-scope';
import { SessionService } from '../../../auth/business/services/session.service';
import { AuthEvents } from '../../../auth/business/services/auth-events';
import { WorkspacesService } from '../../../workspaces/business/services/workspaces.service';
import type { StreamLease } from '../../persistence/interfaces/realtime.interface';
import { RealtimeRepository } from '../../persistence/repositories/realtime.repository';
import {
  cursor,
  eventAudience,
  parseCursor,
  publicEvent,
  validateEvent,
} from '../../api/dtos/event.dto';
import { RealtimeDispatcher } from './realtime-dispatcher';
import { StreamWriter } from './stream-writer';
import { REALTIME_LIMITS as L } from './realtime-settings';
interface ActiveStream {
  context: ResearchContext;
  lease: StreamLease;
  deadline: number;
  closed: boolean;
  close: (destroy?: boolean) => void;
  arm: (deadline: number) => void;
}
@Injectable()
export class RealtimeGateway implements OnModuleInit, OnModuleDestroy {
  private readonly active = new Set<ActiveStream>();
  private readonly releases = new Set<Promise<unknown>>();
  private authEvents?: Subscription;
  private timer?: ReturnType<typeof setInterval>;
  private maintaining?: Promise<void>;
  private stopping = false;
  constructor(
    private readonly repository: RealtimeRepository,
    private readonly dispatcher: RealtimeDispatcher,
    private readonly sessions: SessionService,
    private readonly workspaces: WorkspacesService,
    private readonly events: AuthEvents,
    private readonly clock: AuthClock,
  ) {}
  onModuleInit() {
    if (this.repository.settings.value.realtime.enabled)
      this.authEvents = this.events.changes$.subscribe(({ event, userId }) => {
        if (userId && ['session_revoked', 'password_reset'].includes(event))
          for (const stream of [...this.active])
            if (stream.context.userId === userId) stream.close();
      });
  }
  async connect(request: Request, response: Response, context: ResearchContext) {
    this.repository.requireEnabled();
    if (this.stopping || response.destroyed || request.aborted)
      throw new ServiceUnavailableException();
    const session = await this.sessions.inspect(context.identity);
    const audience = eventAudience(context),
      channel = await this.repository.head(audience);
    const after = parseCursor(request.headers['last-event-id'], audience, channel);
    await this.repository.batch(audience, channel.epoch, after); // Reject a gap before sending SSE headers.
    const lease = await this.repository.acquire(context.identity.sessionId);
    let unsubscribe: (() => void) | undefined, expiry: ReturnType<typeof setTimeout> | undefined;
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    let writer: StreamWriter | undefined;
    const stream: ActiveStream = {
      context,
      lease,
      deadline: 0,
      closed: false,
      arm: (deadline) => {
        stream.deadline = deadline;
        clearTimeout(expiry);
        expiry = setTimeout(() => stream.close(), Math.max(0, deadline - +this.clock.now()));
        expiry.unref();
      },
      close: (destroy = true) => {
        if (stream.closed) return;
        stream.closed = true;
        clearTimeout(expiry);
        clearInterval(heartbeat);
        unsubscribe?.();
        writer?.close();
        request.off('aborted', disconnected);
        response.off('close', disconnected);
        response.off('error', disconnected);
        this.active.delete(stream);
        if (!this.active.size) {
          clearInterval(this.timer);
          this.timer = undefined;
        }
        if (destroy && !response.destroyed) response.destroy();
        const release = this.repository.release(lease).catch(() => undefined);
        this.releases.add(release);
        void release.finally(() => this.releases.delete(release));
      },
    };
    const disconnected = () => stream.close();
    try {
      if (request.aborted || response.destroyed || this.stopping) {
        stream.close();
        return;
      }
      this.active.add(stream);
      request.once('aborted', disconnected);
      response.once('close', disconnected);
      response.once('error', disconnected);
      stream.arm(Math.min(+session.idleExpiresAt, +session.absoluteExpiresAt, +lease.until));
      // Register before the final reads so an in-process revocation cannot race admission.
      const fresh = await this.sessions.inspect(context.identity);
      const current = await this.workspaces.resolve(context.identity);
      if (stream.closed || +this.clock.now() >= stream.deadline) {
        stream.close();
        return;
      }
      if (current.workspaceId !== context.workspaceId) throw new ServiceUnavailableException();
      writer = new StreamWriter(response, () => stream.close());
      // IncomingMessage.close is deliberately NOT used: normal GET request completion fires it.
      response.status(200);
      response.set({
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-store, private',
        'CDN-Cache-Control': 'no-store',
        'Cloudflare-CDN-Cache-Control': 'no-store',
        'X-Accel-Buffering': 'no',
        'X-Content-Type-Options': 'nosniff',
      });
      response.flushHeaders();
      stream.arm(Math.min(+fresh.idleExpiresAt, +fresh.absoluteExpiresAt, +lease.until));
      if (
        !writer.write(
          `id: ${cursor(audience, channel, after)}\nevent: ready\ndata: ${JSON.stringify({ protocol: 1, resync: request.headers['last-event-id'] === undefined })}\n\n`,
        )
      )
        return;
      unsubscribe = this.dispatcher.subscribe({
        audience,
        epoch: channel.epoch,
        cursor: after,
        event: (row) => {
          if (stream.closed || +this.clock.now() >= stream.deadline) {
            stream.close();
            return false;
          }
          validateEvent({ type: row.type, aggregate: row.aggregate, payload: row.payload });
          return writer!.write(
            `id: ${cursor(audience, channel, row.sequence)}\nevent: invalidated\ndata: ${JSON.stringify(publicEvent(row))}\n\n`,
          );
        },
        reset: (code) => {
          if (
            !stream.closed &&
            code === 'EVENT_REPLAY_GAP' &&
            writer!.write(
              'event: resync-required\ndata: {"code":"EVENT_REPLAY_GAP","resync":true}\n\n',
            )
          ) {
            const guard = setTimeout(() => response.destroy(), L.drainMs);
            guard.unref();
            response.once('close', () => clearTimeout(guard));
            response.end();
            stream.close(false);
            return;
          }
          stream.close();
        },
      });
      heartbeat = setInterval(() => {
        if (+this.clock.now() >= stream.deadline) stream.close();
        else if (!response.writableNeedDrain) writer!.write(': heartbeat\n\n');
      }, L.heartbeatMs);
      heartbeat.unref();
      if (!this.timer) {
        this.timer = setInterval(() => {
          void this.maintain();
        }, L.recheckMs);
        this.timer.unref();
      }
    } catch (error) {
      stream.close(response.headersSent);
      if (!response.headersSent) throw error;
    }
  }
  // Shared bounded maintenance; also permits deterministic synthetic-clock validation.
  maintain(): Promise<void> {
    if (this.maintaining) return this.maintaining;
    const pending = this.check();
    this.maintaining = pending;
    void pending.finally(() => {
      if (this.maintaining === pending) this.maintaining = undefined;
    });
    return pending;
  }
  private async check() {
    const streams = [...this.active];
    for (let i = 0; i < streams.length; i += L.concurrentReads)
      await Promise.all(
        streams.slice(i, i + L.concurrentReads).map(async (stream) => {
          if (stream.closed) return;
          try {
            const row = await this.sessions.inspect(stream.context.identity);
            const current = await this.workspaces.resolve(stream.context.identity);
            if (
              current.workspaceId !== stream.context.workspaceId ||
              stream.closed ||
              +this.clock.now() >= stream.deadline ||
              !(await this.repository.renew(stream.lease))
            ) {
              stream.close();
              return;
            }
            if (!stream.closed)
              stream.arm(Math.min(+row.idleExpiresAt, +row.absoluteExpiresAt, +stream.lease.until));
          } catch {
            stream.close();
          }
        }),
      );
  }
  diagnostics() {
    return {
      connections: this.active.size,
      maintaining: !!this.maintaining,
      releasing: this.releases.size,
    };
  }
  async onModuleDestroy() {
    this.stopping = true;
    this.authEvents?.unsubscribe();
    clearInterval(this.timer);
    for (const stream of [...this.active]) stream.close();
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      Promise.allSettled([...this.releases]),
      new Promise((resolve) => {
        timer = setTimeout(resolve, L.drainMs);
        timer.unref();
      }),
    ]);
    clearTimeout(timer);
  }
}
