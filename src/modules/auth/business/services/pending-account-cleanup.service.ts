import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Types } from 'mongoose';
import type { ClientSession } from 'mongoose';
import { AuthSettings } from '../../../../auth/auth-settings';
import { AbuseRepository } from '../../persistence/repositories/abuse.repository';
import { AbuseProtection, DAY_MS } from './abuse-protection.service';
import { UsersRepository } from '../../../users/persistence/repositories/users.repository';
import { UserStatus } from '../../../users/persistence/enums/user-status.enum';
import { CORE_COLLECTIONS, ACTIVITY_COLLECTIONS } from '../../../../database/research-scope';
import { SOCIAL_COLLECTIONS } from '../../../social/persistence/models/social.model';
import { TokenPurpose } from '../../persistence/enums/auth.enums';

@Injectable()
export class PendingAccountCleanup {
  constructor(
    private readonly repo: AbuseRepository,
    private readonly users: UsersRepository,
    private readonly settings: AuthSettings,
    private readonly protection: AbuseProtection,
  ) {}
  async tick() {
    const cfg = this.settings.value.security.cleanup;
    if (cfg.mode === 'disabled') return;
    const now = this.repo.clock.now(),
      owner = randomUUID(),
      lease = await this.repo.transaction(async (tx) => {
        await this.repo.records.updateOne(
          { _id: 'pending-cleanup' },
          { $setOnInsert: { kind: 'control', until: new Date(0) } },
          { upsert: true, session: tx },
        );
        return this.repo.records.findOneAndUpdate(
          { _id: 'pending-cleanup', until: { $lte: now } },
          { $set: { owner, until: new Date(+now + 5 * 60000) } },
          { session: tx, returnDocument: 'after' },
        );
      });
    if (!lease) return;
    const cutoff = new Date(+now - cfg.days * DAY_MS);
    const cursor =
      lease.cursorAt && lease.cursorId
        ? {
            $or: [
              { createdAt: { $gt: lease.cursorAt } },
              { createdAt: lease.cursorAt, _id: { $gt: new Types.ObjectId(lease.cursorId) } },
            ],
          }
        : {};
    const candidates = await this.users.model
      .find({
        status: UserStatus.Unverified,
        emailVerifiedAt: null,
        createdAt: { $lt: cutoff },
        ...cursor,
      })
      .sort({ createdAt: 1, _id: 1 })
      .limit(cfg.batch)
      .lean();
    if (!candidates.length)
      await this.repo.records.updateOne(
        { _id: 'pending-cleanup', owner },
        { $unset: { cursorAt: '', cursorId: '' } },
      );
    for (const user of candidates) {
      try {
        const outcome = await this.repo.transaction(async (tx) => {
          const current = await this.users.byId(user._id, tx);
          if (
            !current ||
            current.status !== UserStatus.Unverified ||
            current.emailVerifiedAt ||
            current.credentialVersion !== 0 ||
            !current.createdAt ||
            current.createdAt >= cutoff
          )
            return 'cleanup_skipped' as const;
          if (cfg.mode !== 'dry-run' && !(await this.users.fence(current, tx, false)))
            return 'cleanup_skipped' as const;
          if (await this.protectedDependencies(user._id, tx)) return 'cleanup_skipped' as const;
          if (cfg.mode === 'dry-run') return 'cleanup_eligible' as const;
          // Accounts with any workspace/history/session are deliberately retained.
          // Only never-verified, fenced, dependency-free pending accounts qualify.
          const db = this.repo.connection;
          await db.collection('auth_tokens').deleteMany(
            {
              userId: user._id,
              purpose: { $in: [TokenPurpose.Verification, TokenPurpose.Reset] },
            },
            { session: tx },
          );
          await db.collection('auth_identities').deleteMany({ userId: user._id }, { session: tx });
          const deleted = await this.users.model.deleteOne(
            {
              _id: user._id,
              status: UserStatus.Unverified,
              emailVerifiedAt: null,
              createdAt: { $lt: cutoff },
              credentialVersion: current.credentialVersion,
            },
            { session: tx },
          );
          if (deleted.deletedCount !== 1) throw new Error('Pending account changed');
          return 'cleanup_removed' as const;
        });
        await this.protection.count(outcome);
      } catch {
        await this.protection.count('cleanup_failed');
      }
      await this.repo.records.updateOne(
        { _id: 'pending-cleanup', owner },
        { $set: { cursorAt: user.createdAt, cursorId: user._id.toString() } },
      );
    }
  }
  private async protectedDependencies(userId: Types.ObjectId, session: ClientSession) {
    const db = this.repo.connection,
      ids = [userId, userId.toString()];
    if (
      await db
        .collection('workspaces')
        .findOne({ createdBy: { $in: ids } }, { session, projection: { _id: 1 } })
    )
      return true;
    if (
      await db
        .collection('workspace_memberships')
        .findOne({ userId: { $in: ids } }, { session, projection: { _id: 1 } })
    )
      return true;
    if (
      await db
        .collection('auth_sessions')
        .findOne({ userId: { $in: ids } }, { session, projection: { _id: 1 } })
    )
      return true;
    const identities = await db
      .collection<{
        provider?: string;
        passwordHash?: unknown;
        issuer?: unknown;
        subject?: unknown;
      }>('auth_identities')
      .find(
        { userId },
        { session, projection: { provider: 1, passwordHash: 1, issuer: 1, subject: 1 } },
      )
      .limit(3)
      .toArray();
    if (
      !identities.length ||
      identities.length > 2 ||
      identities.some((row) => !['password', 'google'].includes(String(row.provider))) ||
      new Set(identities.map((row) => row.provider)).size !== identities.length
    )
      return true;
    if (
      identities.some((row) =>
        row.provider === 'password'
          ? typeof row.passwordHash !== 'string' || !row.passwordHash
          : typeof row.issuer !== 'string' ||
            !row.issuer ||
            typeof row.subject !== 'string' ||
            !row.subject,
      )
    )
      return true;
    if (
      await db.collection('auth_tokens').findOne(
        {
          userId: { $in: ids },
          purpose: { $nin: [TokenPurpose.Verification, TokenPurpose.Reset] },
        },
        { session, projection: { _id: 1 } },
      )
    )
      return true;
    for (const name of [...CORE_COLLECTIONS, ...ACTIVITY_COLLECTIONS, ...SOCIAL_COLLECTIONS]) {
      if (
        await db.collection<{ _id: Types.ObjectId | string }>(name).findOne(
          {
            $or: [
              { userId: { $in: ids } },
              { createdBy: { $in: ids } },
              { creator: { $in: ids } },
              { recipient: { $in: ids } },
              { actor: { $in: ids } },
              { users: { $in: ids } },
              { _id: { $in: ids } },
            ],
          },
          { session, projection: { _id: 1 } },
        )
      )
        return true;
    }
    return false;
  }
}
