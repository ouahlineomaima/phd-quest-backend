export const SECURITY_COLLECTION = 'auth_security_controls';
export interface SecurityControl {
  _id: string;
  kind: string;
  expiresAt?: Date;
  until?: Date;
  total?: number;
  normal?: number;
  counters?: Record<string, number>;
  state?: 'reserved' | 'sent' | 'retry' | 'uncertain' | 'rejected';
  owner?: string;
  leaseUntil?: Date;
  createdAt?: Date;
  day?: string;
  month?: string;
  payload?: string;
  providerId?: string;
  priority?: 'auth' | 'normal';
  cursorAt?: Date;
  cursorId?: string;
}
