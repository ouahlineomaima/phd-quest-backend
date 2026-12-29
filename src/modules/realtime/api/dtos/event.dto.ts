import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { requireResearchScope } from '../../../../database/research-scope';
import type { ResearchContext } from '../../../../database/research-scope';
import type {
  EventAudience,
  EventChannel,
  EventInput,
  RealtimeRecord,
} from '../../persistence/interfaces/realtime.interface';
import { RealtimeEventType, REALTIME_RESOURCES } from '../../persistence/enums/realtime.enums';
const UUID = '[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}';
export function eventAudience(context: ResearchContext): EventAudience {
  requireResearchScope(context);
  return {
    key: context.userId + ':' + context.workspaceId,
    userId: context.userId,
    workspaceId: context.workspaceId,
  };
}
export function cursor(audience: EventAudience, channel: EventChannel, sequence: number) {
  return `v1.${audience.workspaceId}.${audience.userId}.${channel.epoch}.${sequence}`;
}
export function replayGap(): never {
  throw new ConflictException({
    code: 'EVENT_REPLAY_GAP',
    message: 'Reload authoritative state before reconnecting without a cursor.',
    details: { resync: true },
  });
}
export function parseCursor(raw: unknown, audience: EventAudience, channel: EventChannel) {
  if (raw === undefined) return channel.sequence;
  const match =
    typeof raw === 'string' && raw.length <= 180
      ? new RegExp(
          '^v1\\.([a-f0-9]{24})\\.([a-f0-9]{24})\\.(' + UUID + ')\\.(0|[1-9][0-9]{0,15})$',
        ).exec(raw)
      : null;
  if (!match || !Number.isSafeInteger(Number(match[4])))
    throw new BadRequestException({
      code: 'EVENT_CURSOR_INVALID',
      message: 'Invalid event cursor.',
    });
  if (match[1] !== audience.workspaceId || match[2] !== audience.userId)
    throw new ForbiddenException({
      code: 'EVENT_CURSOR_FORBIDDEN',
      message: 'This cursor is not authorized.',
    });
  if (match[3] !== channel.epoch || Number(match[4]) > channel.sequence) replayGap();
  return Number(match[4]);
}
export function validateEvent(input: EventInput): EventInput {
  const item = input as unknown as Record<string, unknown>;
  if (!item || Object.keys(item).some((k) => !['type', 'aggregate', 'payload'].includes(k)))
    throw new BadRequestException('Invalid registered event.');
  const aggregate = input.aggregate,
    payload = input.payload;
  if (
    input.type !== RealtimeEventType.Invalidated ||
    !aggregate ||
    Object.keys(aggregate).some((k) => !['type', 'id', 'version'].includes(k)) ||
    !(REALTIME_RESOURCES as readonly string[]).includes(aggregate.type) ||
    typeof aggregate.id !== 'string' ||
    !/^[A-Za-z0-9:_./-]{1,160}$/.test(aggregate.id) ||
    !(typeof aggregate.version === 'number'
      ? Number.isSafeInteger(aggregate.version) && aggregate.version >= 0
      : typeof aggregate.version === 'string' &&
        new RegExp('^' + UUID + '$').test(aggregate.version)) ||
    !payload ||
    Object.keys(payload).length !== 1 ||
    !['created', 'updated', 'deleted', 'restored'].includes(payload.reason)
  )
    throw new BadRequestException(
      'Event type, aggregate version and minimal payload must be registered.',
    );
  return { type: input.type, aggregate: { ...aggregate }, payload: { reason: payload.reason } };
}
export function publicEvent(row: RealtimeRecord) {
  return {
    eventId: row._id,
    schemaVersion: row.schemaVersion,
    type: row.type,
    sequence: row.sequence,
    aggregate: row.aggregate,
    payload: row.payload,
    createdAt: row.createdAt.toISOString(),
  };
}
