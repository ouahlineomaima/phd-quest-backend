import type { RealtimeEventType, REALTIME_RESOURCES } from '../enums/realtime.enums';
export interface EventAudience {
  key: string;
  userId: string;
  workspaceId: string;
}
export interface EventInput {
  type: RealtimeEventType;
  aggregate: {
    type: (typeof REALTIME_RESOURCES)[number];
    id: string;
    version: number | string;
  };
  payload: { reason: 'created' | 'updated' | 'deleted' | 'restored' };
}
export interface RealtimeRecord extends EventInput {
  _id: string;
  schemaVersion: 1;
  audience: string;
  sequence: number;
  createdAt: Date;
  expiresAt: Date;
}
export interface EventChannel {
  _id: string;
  epoch: string;
  sequence: number;
}
export interface StreamLease {
  id: string;
  globalId: string;
  sessionId: string;
  sessionSlot: number;
  until: Date;
}
