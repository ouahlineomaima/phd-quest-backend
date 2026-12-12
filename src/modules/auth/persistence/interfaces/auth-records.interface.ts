import type { Types } from 'mongoose';
import type { IdentityProvider, TokenPurpose } from '../enums/auth.enums';
export interface IdentityRecord {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  provider: IdentityProvider;
  issuer?: string;
  subject?: string;
  passwordHash?: string;
  createdAt: Date;
  updatedAt: Date;
}
export interface SessionRecord {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  tokenHash: string;
  csrfToken: string;
  credentialVersion: number;
  createdAt: Date;
  updatedAt: Date;
  lastActivityAt: Date;
  authenticatedAt: Date;
  reauthenticatedAt: Date;
  idleExpiresAt: Date;
  absoluteExpiresAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
  mutationFence: number;
}
export interface TokenRecord {
  challengeVerifiedAt?: Date;
  _id: Types.ObjectId;
  purpose: TokenPurpose;
  tokenHash: string;
  userId?: Types.ObjectId;
  credentialVersion?: number;
  browserHash: string;
  csrfHash?: string;
  expiresAt: Date;
  consumedAt: Date | null;
  invalidatedAt: Date | null;
  nonce?: string;
  verifier?: string;
  intent?: 'login' | 'link';
  authSessionId?: Types.ObjectId;
  returnPath?: string;
  createdAt: Date;
  updatedAt: Date;
}
export interface RateRecord {
  _id: Types.ObjectId;
  bucketKey: string;
  windowStart: Date;
  count: number;
  groups?: Record<string, number>;
  expiresAt: Date;
}
