import { Injectable, OnModuleInit } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import { AuthSettings, AuthClock } from '../../../../auth/auth-settings';
import { ensureProductionBoundary, PRODUCTION_MARKER } from '../../../../auth/production-boundary';
import { UsersRepository } from '../../../users/persistence/repositories/users.repository';
import { WorkspacesRepository } from '../../../workspaces/persistence/repositories/workspaces.repository';
import { WORKSPACE_COLLECTIONS } from '../../../workspaces/persistence/models/workspace.model';
import { CORE_COLLECTIONS, ACTIVITY_COLLECTIONS } from '../../../../database/research-scope';
import { SOCIAL_COLLECTIONS } from '../../../social/persistence/models/social.model';
import { NOTICE_COLLECTIONS } from '../../../notifications/persistence/models/notification.model';
import { REALTIME_COLLECTIONS } from '../../../realtime/persistence/models/realtime.model';
import { CHALLENGE_COLLECTIONS } from '../../../challenges/persistence/models/challenge.model';
import { SECURITY_COLLECTION } from '../models/security-control';
import { IDENTITY_MODEL, SESSION_MODEL, TOKEN_MODEL, RATE_MODEL } from '../models/auth.model';
import { IdentityProvider, TokenPurpose } from '../enums/auth.enums';
import type {
  IdentityRecord,
  SessionRecord,
  TokenRecord,
  RateRecord,
} from '../interfaces/auth-records.interface';
const secrets =
  '+tokenHash +csrfToken +credentialVersion +mutationFence +browserHash +csrfHash +nonce +verifier';
export const AUTH_COLLECTIONS = [
  SECURITY_COLLECTION,
  'auth_users',
  'auth_identities',
  'auth_sessions',
  'auth_tokens',
  'auth_rate_limits',
] as const;
@Injectable()
export class AuthRepository implements OnModuleInit {
  constructor(
    @InjectConnection() readonly connection: Connection,
    @InjectModel(IDENTITY_MODEL) readonly identities: Model<IdentityRecord>,
    @InjectModel(SESSION_MODEL) readonly sessions: Model<SessionRecord>,
    @InjectModel(TOKEN_MODEL) readonly tokens: Model<TokenRecord>,
    @InjectModel(RATE_MODEL) readonly rates: Model<RateRecord>,
    private readonly users: UsersRepository,
    private readonly settings: AuthSettings,
    private readonly clock: AuthClock,
    private readonly workspaces: WorkspacesRepository,
  ) {}
  async onModuleInit() {
    const cfg = this.settings.value;
    if (this.connection.name !== cfg.database)
      throw new Error('Authentication database boundary refused.');
    const existing = (await this.connection.db!.listCollections().toArray()).map((c) => c.name);
    if (
      existing.some(
        (name) =>
          !(
            [
              ...AUTH_COLLECTIONS,
              ...WORKSPACE_COLLECTIONS,
              ...CORE_COLLECTIONS,
              ...ACTIVITY_COLLECTIONS,
              ...SOCIAL_COLLECTIONS,
              ...NOTICE_COLLECTIONS,
              ...REALTIME_COLLECTIONS,
              ...CHALLENGE_COLLECTIONS,
              '_auth_development',
              '_test_owner',
              ...(cfg.mode === 'auth-production' ? [PRODUCTION_MARKER] : []),
            ] as string[]
          ).includes(name),
      )
    )
      throw new Error('Authentication database contains unrelated collections.');
    if (cfg.mode === 'auth-test') {
      if (
        !(await this.connection
          .db!.collection<{ _id: string }>('_test_owner')
          .findOne({ _id: cfg.testOwner! }))
      )
        throw new Error('Authentication test ownership proof required.');
    } else if (cfg.mode === 'auth-production') {
      await ensureProductionBoundary(this.connection, cfg);
    } else {
      const marker = await this.connection
        .collection<{
          _id: string;
          application: string;
          version: number;
          uxDemoOwner?: string;
          socialAcceptanceOwner?: string;
          fixtureVersion?: number;
        }>('_auth_development')
        .findOne({ _id: 'auth-dev' });
      if (!marker && existing.length)
        throw new Error('Nonempty authentication development database lacks its marker.');
      if (
        cfg.database === 'phd_quest_social_acceptance' &&
        (!marker || typeof marker.socialAcceptanceOwner !== 'string' || marker.fixtureVersion !== 1)
      )
        throw new Error('Social acceptance ownership marker required.');
      if (!marker)
        await this.connection
          .collection<{ _id: string; application: string; version: number }>('_auth_development')
          .insertOne({ _id: 'auth-dev', application: 'phd-quest-auth', version: 1 });
      else if (marker.application !== 'phd-quest-auth' || marker.version !== 1)
        throw new Error('Authentication development marker mismatch.');
      if (
        cfg.database === 'phd_quest_ux_demo' &&
        (!marker || typeof marker.uxDemoOwner !== 'string' || marker.fixtureVersion !== 1)
      )
        throw new Error('UX demo ownership marker required.');
    }
    for (const model of [this.users.model, this.identities, this.sessions, this.tokens, this.rates])
      await model.createCollection();
    await this.users.model.collection.createIndex(
      { emailNormalized: 1 },
      { unique: true, name: 'auth_email_unique' },
    );
    await this.identities.collection.createIndex(
      { userId: 1, provider: 1 },
      { unique: true, name: 'auth_user_provider_unique' },
    );
    await this.identities.collection.createIndex(
      { provider: 1, issuer: 1, subject: 1 },
      {
        unique: true,
        name: 'auth_external_subject_unique',
        partialFilterExpression: { provider: 'google' },
      },
    );
    await this.sessions.collection.createIndex(
      { tokenHash: 1 },
      { unique: true, name: 'auth_session_digest_unique' },
    );
    await this.sessions.collection.createIndex({ userId: 1, revokedAt: 1 });
    await this.sessions.collection.createIndex(
      { expiresAt: 1 },
      { expireAfterSeconds: 0, name: 'auth_session_expiry' },
    );
    await this.tokens.collection.createIndex(
      { tokenHash: 1 },
      { unique: true, name: 'auth_token_digest_unique' },
    );
    await this.tokens.collection.createIndex({ userId: 1, purpose: 1, consumedAt: 1 });
    await this.tokens.collection.createIndex(
      { expiresAt: 1 },
      { expireAfterSeconds: 0, name: 'auth_token_expiry' },
    );
    await this.rates.collection.createIndex(
      { bucketKey: 1, windowStart: 1 },
      { unique: true, name: 'auth_rate_bucket_unique' },
    );
    await this.rates.collection.createIndex(
      { expiresAt: 1 },
      { expireAfterSeconds: 0, name: 'auth_rate_expiry' },
    );
    await this.workspaces.initializeIndexes();
    try {
      await this.connection.db!.createCollection(SECURITY_COLLECTION);
    } catch (error) {
      if (!error || typeof error !== 'object' || !('code' in error) || error.code !== 48)
        throw error;
    }
    await this.connection
      .collection(SECURITY_COLLECTION)
      .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0, name: 'auth_security_expiry' });
    await this.connection
      .collection(SECURITY_COLLECTION)
      .createIndex({ kind: 1, until: 1 }, { name: 'auth_email_rolling_window' });
    await this.users.model.collection.createIndex(
      { status: 1, emailVerifiedAt: 1, createdAt: 1, _id: 1 },
      { name: 'auth_pending_cleanup' },
    );
  }
  transaction<T>(work: (session: ClientSession) => Promise<T>): Promise<T> {
    return this.connection.transaction(work, {
      readConcern: { level: 'snapshot' },
      writeConcern: { w: 'majority' },
      maxCommitTimeMS: 10000,
    });
  }
  identity(userId: Types.ObjectId, provider: IdentityProvider, session?: ClientSession) {
    return this.identities
      .findOne({ userId, provider })
      .select('+passwordHash')
      .session(session ?? null)
      .lean()
      .exec();
  }
  async identityProviders(userId: Types.ObjectId) {
    const rows = await this.identities.find({ userId }).select('provider -_id').lean().exec();
    return [...new Set(rows.map((row) => row.provider))].sort();
  }
  external(issuer: string, subject: string, session?: ClientSession) {
    return this.identities
      .findOne({ provider: IdentityProvider.Google, issuer, subject })
      .session(session ?? null)
      .lean()
      .exec();
  }
  async createIdentity(fields: Partial<IdentityRecord>, session: ClientSession) {
    const [row] = await this.identities.create([fields], { session });
    return row.toObject();
  }
  replacePassword(id: Types.ObjectId, hash: string, session: ClientSession) {
    return this.identities.updateOne(
      { _id: id, provider: IdentityProvider.Password },
      { $set: { passwordHash: hash } },
      { session },
    );
  }
  async newToken(fields: Partial<TokenRecord>, session: ClientSession) {
    const [row] = await this.tokens.create([fields], { session });
    return row.toObject();
  }
  token(tokenHash: string, purpose: TokenPurpose, session?: ClientSession) {
    return this.tokens
      .findOne({
        tokenHash,
        purpose,
        consumedAt: null,
        invalidatedAt: null,
        expiresAt: { $gt: this.clock.now() },
      })
      .select(secrets)
      .session(session ?? null)
      .lean()
      .exec();
  }
  invalidate(userId: Types.ObjectId, purpose: TokenPurpose, session: ClientSession) {
    return this.tokens.updateMany(
      { userId, purpose, consumedAt: null, invalidatedAt: null },
      { $set: { invalidatedAt: this.clock.now() } },
      { session },
    );
  }
  consume(token: TokenRecord, session: ClientSession) {
    return this.tokens.updateOne(
      {
        _id: token._id,
        purpose: token.purpose,
        consumedAt: null,
        invalidatedAt: null,
        expiresAt: { $gt: this.clock.now() },
      },
      { $set: { consumedAt: this.clock.now() } },
      { session },
    );
  }
  async newSession(fields: Partial<SessionRecord>, session: ClientSession) {
    const [row] = await this.sessions.create([fields], { session });
    return row.toObject();
  }
  sessionByHash(tokenHash: string, session?: ClientSession) {
    const now = this.clock.now();
    return this.sessions
      .findOne({
        tokenHash,
        revokedAt: null,
        idleExpiresAt: { $gt: now },
        absoluteExpiresAt: { $gt: now },
      })
      .select(secrets)
      .session(session ?? null)
      .lean()
      .exec();
  }
  sessionById(id: Types.ObjectId, userId: Types.ObjectId, session?: ClientSession) {
    const now = this.clock.now();
    return this.sessions
      .findOne({
        _id: id,
        userId,
        revokedAt: null,
        idleExpiresAt: { $gt: now },
        absoluteExpiresAt: { $gt: now },
      })
      .select(secrets)
      .session(session ?? null)
      .lean()
      .exec();
  }
  touch(row: SessionRecord, interval: number, idleDuration: number) {
    const now = this.clock.now(),
      expires = new Date(Math.min(now.getTime() + idleDuration, row.absoluteExpiresAt.getTime()));
    return this.sessions.updateOne(
      {
        _id: row._id,
        revokedAt: null,
        lastActivityAt: { $lte: new Date(now.getTime() - interval) },
        idleExpiresAt: { $gt: now },
        absoluteExpiresAt: { $gt: now },
      },
      { $set: { lastActivityAt: now, idleExpiresAt: expires, expiresAt: expires } },
    );
  }
  fenceSession(row: SessionRecord, session: ClientSession) {
    const now = this.clock.now();
    return this.sessions.updateOne(
      {
        _id: row._id,
        userId: row.userId,
        credentialVersion: row.credentialVersion,
        revokedAt: null,
        idleExpiresAt: { $gt: now },
        absoluteExpiresAt: { $gt: now },
      },
      { $inc: { mutationFence: 1 } },
      { session },
    );
  }
  listSessions(userId: Types.ObjectId) {
    return this.sessions
      .find({
        userId,
        revokedAt: null,
        idleExpiresAt: { $gt: this.clock.now() },
        absoluteExpiresAt: { $gt: this.clock.now() },
      })
      .select('_id createdAt lastActivityAt authenticatedAt idleExpiresAt absoluteExpiresAt')
      .sort({ createdAt: -1, _id: 1 })
      .lean()
      .exec();
  }
  revoke(userId: Types.ObjectId, id: Types.ObjectId | undefined, session: ClientSession) {
    return this.sessions.updateMany(
      { userId, ...(id ? { _id: id } : {}), revokedAt: null },
      { $set: { revokedAt: this.clock.now() } },
      { session },
    );
  }
  ownsSession(id: string, userId: string, session: ClientSession) {
    return this.sessions.exists({ _id: id, userId }).session(session);
  }
  reauthenticateSession(id: Types.ObjectId, at: Date, session: ClientSession) {
    return this.sessions.updateOne({ _id: id }, { $set: { reauthenticatedAt: at } }, { session });
  }
  async incrementRateGroup(bucketKey: string, windowStart: Date, expiresAt: Date, group: string) {
    for (let attempt = 0; ; attempt++) {
      try {
        const row = await this.rates
          .findOneAndUpdate(
            { bucketKey, windowStart },
            { $inc: { count: 1, [`groups.${group}`]: 1 }, $setOnInsert: { expiresAt } },
            { upsert: true, new: true, setDefaultsOnInsert: true },
          )
          .lean();
        return row.groups ?? {};
      } catch (error) {
        if (attempt < 2 && error instanceof Error && 'code' in error && error.code === 11000)
          continue;
        throw error;
      }
    }
  }
  async incrementRate(bucketKey: string, windowStart: Date, expiresAt: Date) {
    for (let attempt = 0; ; attempt++) {
      try {
        const row = await this.rates
          .findOneAndUpdate(
            { bucketKey, windowStart },
            { $inc: { count: 1 }, $setOnInsert: { expiresAt } },
            { upsert: true, new: true, setDefaultsOnInsert: true },
          )
          .lean();
        return row.count;
      } catch (error) {
        if (attempt < 2 && error instanceof Error && 'code' in error && error.code === 11000)
          continue;
        throw error;
      }
    }
  }
}
