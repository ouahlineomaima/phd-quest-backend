import { Schema } from 'mongoose';
import { IdentityProvider, TokenPurpose } from '../enums/auth.enums';
import type {
  IdentityRecord,
  SessionRecord,
  TokenRecord,
  RateRecord,
} from '../interfaces/auth-records.interface';
const options = { timestamps: true, strict: 'throw' as const, autoCreate: false, autoIndex: false };
export const IDENTITY_MODEL = 'AuthIdentity',
  SESSION_MODEL = 'AuthSession',
  TOKEN_MODEL = 'AuthToken',
  RATE_MODEL = 'AuthRateLimit';
export const identitySchema = new Schema<IdentityRecord>(
  {
    userId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    provider: {
      type: String,
      enum: Object.values(IdentityProvider),
      required: true,
      immutable: true,
    },
    issuer: { type: String, immutable: true },
    subject: { type: String, immutable: true, maxlength: 255 },
    passwordHash: { type: String, select: false },
  },
  { ...options, collection: 'auth_identities' },
);
export const sessionSchema = new Schema<SessionRecord>(
  {
    userId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    tokenHash: { type: String, required: true, select: false, immutable: true },
    csrfToken: { type: String, required: true, select: false },
    credentialVersion: { type: Number, required: true, select: false },
    lastActivityAt: { type: Date, required: true },
    authenticatedAt: { type: Date, required: true },
    reauthenticatedAt: { type: Date, required: true },
    idleExpiresAt: { type: Date, required: true },
    absoluteExpiresAt: { type: Date, required: true, immutable: true },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    mutationFence: { type: Number, default: 0, select: false },
  },
  { ...options, collection: 'auth_sessions' },
);
export const tokenSchema = new Schema<TokenRecord>(
  {
    purpose: { type: String, enum: Object.values(TokenPurpose), required: true, immutable: true },
    tokenHash: { type: String, required: true, select: false, immutable: true },
    userId: Schema.Types.ObjectId,
    credentialVersion: Number,
    browserHash: { type: String, required: true, select: false },
    csrfHash: { type: String, select: false },
    expiresAt: { type: Date, required: true },
    consumedAt: { type: Date, default: null },
    invalidatedAt: { type: Date, default: null },
    nonce: { type: String, select: false },
    verifier: { type: String, select: false },
    intent: { type: String, enum: ['login', 'link'] },
    authSessionId: Schema.Types.ObjectId,
    returnPath: String,
    challengeVerifiedAt: Date,
  },
  { ...options, collection: 'auth_tokens' },
);
export const rateSchema = new Schema<RateRecord>(
  {
    bucketKey: { type: String, required: true },
    windowStart: { type: Date, required: true },
    count: { type: Number, required: true, min: 0 },
    groups: { type: Map, of: Number },
    expiresAt: { type: Date, required: true },
  },
  { ...options, collection: 'auth_rate_limits' },
);
