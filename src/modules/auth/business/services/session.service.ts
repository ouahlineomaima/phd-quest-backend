import {
  Injectable,
  UnauthorizedException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ClientSession, Types } from 'mongoose';
import {
  AuthClock,
  SESSION_ABSOLUTE,
  SESSION_IDLE,
  SESSION_TOUCH,
  RECENT_AUTH,
} from '../../../../auth/auth-settings';
import {
  UsersRepository,
  publicUser,
} from '../../../users/persistence/repositories/users.repository';
import { UserStatus } from '../../../users/persistence/enums/user-status.enum';
import type { UserRecord } from '../../../users/persistence/interfaces/user.interface';
import type { SessionRecord } from '../../persistence/interfaces/auth-records.interface';
import type { AuthenticatedIdentity } from '../../api/contracts/auth-context';
import { AuthRepository } from '../../persistence/repositories/auth.repository';
import { digest, randomToken, validToken, sameSecret } from './auth-crypto';
import { AuthEvents } from './auth-events';
import { WorkspacesService } from '../../../workspaces/business/services/workspaces.service';
export function invalidLogin(): never {
  throw new UnauthorizedException({
    code: 'INVALID_CREDENTIALS',
    message: 'The supplied credentials are invalid.',
  });
}
export function invalidSession(): never {
  throw new UnauthorizedException({ code: 'AUTH_REQUIRED', message: 'Sign in again to continue.' });
}
@Injectable()
export class SessionService {
  constructor(
    private readonly repository: AuthRepository,
    private readonly users: UsersRepository,
    private readonly clock: AuthClock,
    private readonly events: AuthEvents,
    private readonly workspaces: WorkspacesService,
  ) {}
  async issue(user: UserRecord, transaction: ClientSession) {
    const current = await this.users.fence(user, transaction);
    if (!current) invalidLogin();
    await this.workspaces.ensurePersonal(current._id, transaction);
    const token = randomToken(),
      now = this.clock.now(),
      absolute = new Date(now.getTime() + SESSION_ABSOLUTE),
      idle = new Date(now.getTime() + SESSION_IDLE);
    const row = await this.repository.newSession(
      {
        userId: current._id,
        tokenHash: digest(token),
        csrfToken: randomToken(),
        credentialVersion: current.credentialVersion,
        createdAt: now,
        lastActivityAt: now,
        authenticatedAt: now,
        reauthenticatedAt: now,
        idleExpiresAt: idle,
        absoluteExpiresAt: absolute,
        expiresAt: idle,
        revokedAt: null,
        mutationFence: 0,
      },
      transaction,
    );
    return { token, row, user: publicUser(current) };
  }
  async resolve(token: unknown, touch = true) {
    if (!validToken(token)) invalidSession();
    const row = await this.repository.sessionByHash(digest(token));
    if (!row) invalidSession();
    const user = await this.users.byId(row.userId);
    if (
      !user ||
      user.status !== UserStatus.Active ||
      !user.emailVerifiedAt ||
      user.credentialVersion !== row.credentialVersion
    )
      invalidSession();
    if (touch && this.clock.now().getTime() - row.lastActivityAt.getTime() >= SESSION_TOUCH)
      await this.repository.touch(row, SESSION_TOUCH, SESSION_IDLE);
    return { row, identity: this.context(user, row) };
  }
  private context(user: UserRecord, row: SessionRecord): AuthenticatedIdentity {
    return Object.freeze({
      userId: user._id.toString(),
      sessionId: row._id.toString(),
      credentialVersion: user.credentialVersion,
      authenticatedAt: row.authenticatedAt,
      reauthenticatedAt: row.reauthenticatedAt,
      user: Object.freeze(publicUser(user)),
    });
  }
  csrf(row: SessionRecord, candidate: unknown) {
    if (!validToken(candidate) || !sameSecret(candidate, row.csrfToken))
      throw new ForbiddenException({
        code: 'CSRF_REQUIRED',
        message: 'Refresh the authentication security token and try again.',
      });
  }
  recent(identity: AuthenticatedIdentity) {
    if (this.clock.now().getTime() - identity.reauthenticatedAt.getTime() > RECENT_AUTH)
      throw new ForbiddenException({
        code: 'REAUTHENTICATION_REQUIRED',
        message: 'Confirm your credentials again before this sensitive action.',
      });
  }
  async validateInside(identity: AuthenticatedIdentity, tx: ClientSession) {
    const user = await this.users.byId(identity.userId, tx),
      row = await this.repository.sessionById(
        new Types.ObjectId(identity.sessionId),
        new Types.ObjectId(identity.userId),
        tx,
      );
    if (
      !user ||
      !row ||
      user.status !== UserStatus.Active ||
      !user.emailVerifiedAt ||
      user.credentialVersion !== identity.credentialVersion ||
      row.credentialVersion !== user.credentialVersion
    )
      invalidSession();
    if (!(await this.users.fence(user, tx))) invalidSession();
    if (!(await this.repository.fenceSession(row, tx)).modifiedCount) invalidSession();
    return { user, row };
  }
  // Read-only streaming checks must never touch idle expiry or authorization fences.
  async inspect(identity: AuthenticatedIdentity) {
    const row = await this.repository.sessionById(
      new Types.ObjectId(identity.sessionId),
      new Types.ObjectId(identity.userId),
    );
    const user = await this.users.byId(identity.userId);
    if (
      !row ||
      !user ||
      user.status !== UserStatus.Active ||
      !user.emailVerifiedAt ||
      user.credentialVersion !== identity.credentialVersion ||
      row.credentialVersion !== user.credentialVersion
    )
      invalidSession();
    return row;
  }
  async csrfFor(identity: AuthenticatedIdentity) {
    return this.repository.transaction(async (tx) => {
      const row = await this.repository.sessionById(
        new Types.ObjectId(identity.sessionId),
        new Types.ObjectId(identity.userId),
        tx,
      );
      if (!row) invalidSession();
      return { csrfToken: row.csrfToken };
    });
  }
  async list(identity: AuthenticatedIdentity) {
    return (await this.repository.listSessions(new Types.ObjectId(identity.userId))).map((s) => ({
      id: s._id.toString(),
      current: s._id.toString() === identity.sessionId,
      createdAt: s.createdAt.toISOString(),
      lastActivityAt: s.lastActivityAt.toISOString(),
      idleExpiresAt: s.idleExpiresAt.toISOString(),
      absoluteExpiresAt: s.absoluteExpiresAt.toISOString(),
    }));
  }
  async logout(identity: AuthenticatedIdentity | null, all = false, target?: string) {
    if (!identity) return { revoked: true };
    if (all || target) this.recent(identity);
    if (target && !/^[a-f0-9]{24}$/.test(target)) throw new NotFoundException();
    await this.repository.transaction(async (tx) => {
      await this.validateInside(identity, tx);
      if (target && !(await this.repository.ownsSession(target, identity.userId, tx)))
        throw new NotFoundException();
      await this.repository.revoke(
        new Types.ObjectId(identity.userId),
        all ? undefined : new Types.ObjectId(target ?? identity.sessionId),
        tx,
      );
    });
    this.events.record('session_revoked', identity.userId);
    return { revoked: true };
  }
}
