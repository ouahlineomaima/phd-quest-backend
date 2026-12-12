import { ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import { Types } from 'mongoose';
import { AuthClock, AuthSettings } from '../../../../auth/auth-settings';
import { registrationAllowed } from '../../../../auth/registration-policy';
import { UsersRepository } from '../../../users/persistence/repositories/users.repository';
import { publicUser } from '../../../users/persistence/repositories/users.repository';
import { UserStatus } from '../../../users/persistence/enums/user-status.enum';
import { AuthEmailService } from '../../../email/business/services/auth-email';
import { AuthRepository } from '../../persistence/repositories/auth.repository';
import { IdentityProvider, TokenPurpose } from '../../persistence/enums/auth.enums';
import { AuthenticatedIdentity } from '../../api/contracts/auth-context';
import { PasswordService, validatePassword } from './password.service';
import { SessionService, invalidLogin } from './session.service';
import { AuthTokens, invalidAuthToken } from './token.service';
import { digest, sameSecret, validToken } from './auth-crypto';
import { AuthEvents } from './auth-events';
import { WorkspacesService } from '../../../workspaces/business/services/workspaces.service';
import { AbuseProtection, SecurityLimit } from './abuse-protection.service';
import { EmailBudgetService } from '../../../email/business/services/email-budget.service';

export const canonicalEmail = (email: string) => email.trim().toLowerCase();
export const accepted = () => ({
  message:
    'If eligible, your email request has been processed. If no link arrives, wait and explicitly request a fresh link.',
});
export function duplicateKey(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly users: UsersRepository,
    private readonly repository: AuthRepository,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionService,
    private readonly tokens: AuthTokens,
    private readonly mail: AuthEmailService,
    private readonly clock: AuthClock,
    private readonly events: AuthEvents,
    private readonly workspaces: WorkspacesService,
    private readonly settings: AuthSettings,
    private readonly protection: AbuseProtection,
    private readonly emailBudget: EmailBudgetService,
  ) {}
  updateProfile(identity: AuthenticatedIdentity, displayName: string, expected: string) {
    return this.repository.transaction(async (tx) => {
      await this.sessions.validateInside(identity, tx);
      const saved = await this.users.rename(identity.userId, expected, displayName, tx);
      if (!saved)
        throw new ConflictException(
          'The display name changed. Reload the account page before saving again.',
        );
      return { user: publicUser(saved) };
    });
  }
  updateWorkspace(identity: AuthenticatedIdentity, name: string, expected: string) {
    return this.repository.transaction(async (tx) => {
      await this.sessions.validateInside(identity, tx);
      return this.workspaces.rename(identity, name, expected, tx);
    });
  }
  async me(identity: AuthenticatedIdentity) {
    return {
      user: identity.user,
      methods: await this.repository.identityProviders(new Types.ObjectId(identity.userId)),
    };
  }
  async register(
    input: { email: string; displayName: string; password: string; passwordConfirmation: string },
    browser: string,
  ) {
    validatePassword(input.password, input.passwordConfirmation);
    if (!registrationAllowed(this.settings.value, input.email)) {
      await this.protection.count('registration_rejections');
      return accepted();
    }
    await this.protection.registrationAttempt();
    await this.emailBudget.checkAvailability();
    const email = canonicalEmail(input.email);
    if (await this.users.byEmail(email)) return accepted();
    const hash = await this.protection.hash(() => this.passwords.hash(input.password));
    // Hashing may straddle midnight; initialize the new day's shared rows before
    // the account transaction without consuming an admission.
    await this.protection.prepareAdmission();
    try {
      const delivery = await this.repository.transaction(async (tx) => {
        if (await this.users.byEmail(email, tx)) return null;
        await this.protection.admit(tx);
        const user = await this.users.create(email, input.displayName.trim(), tx);
        await this.repository.createIdentity(
          { userId: user._id, provider: IdentityProvider.Password, passwordHash: hash },
          tx,
        );
        return {
          user,
          token: await this.tokens.action(user, TokenPurpose.Verification, browser, tx),
        };
      });
      if (delivery) {
        this.protection.logCommitted('registration_admissions');
        await this.mail.send(email, delivery.user.displayName, delivery.token, 'verification');
      }
    } catch (error) {
      if (error instanceof SecurityLimit) {
        await this.protection.count('registration_rejections');
        throw error;
      }
      if (!duplicateKey(error)) throw error;
    }
    return accepted();
  }
  async login(emailInput: string, password: string) {
    const user = await this.users.byEmail(canonicalEmail(emailInput));
    const identity = user
      ? await this.repository.identity(user._id, IdentityProvider.Password)
      : null;
    if (
      !(await this.passwords.verify(identity?.passwordHash, password)) ||
      !user ||
      !identity ||
      user.status === UserStatus.Disabled
    ) {
      this.events.record('login_failed');
      invalidLogin();
    }
    if (user.status !== UserStatus.Active || !user.emailVerifiedAt)
      throw new ForbiddenException({
        code: 'VERIFICATION_REQUIRED',
        message: 'Verify your email before signing in.',
      });
    const upgraded =
      identity.passwordHash && this.passwords.needsRehash(identity.passwordHash)
        ? await this.passwords.hash(password)
        : null;
    const session = await this.repository.transaction(async (tx) => {
      const current = await this.users.byId(user._id, tx),
        credential = await this.repository.identity(user._id, IdentityProvider.Password, tx);
      if (
        !current ||
        current.credentialVersion !== user.credentialVersion ||
        credential?.passwordHash !== identity.passwordHash
      )
        invalidLogin();
      if (upgraded) await this.repository.replacePassword(identity._id, upgraded, tx);
      return this.sessions.issue(current, tx);
    });
    this.events.record('login_success', user._id.toString());
    return session;
  }
  async resend(
    email: string,
    browser: string,
    purpose: TokenPurpose.Verification | TokenPurpose.Reset,
  ) {
    // Global availability is checked uniformly, before looking up the address.
    await this.emailBudget.checkAvailability();
    const delivery = await this.repository.transaction(async (tx) => {
      const user = await this.users.byEmail(canonicalEmail(email), tx);
      if (
        !user ||
        user.status === UserStatus.Disabled ||
        (purpose === TokenPurpose.Verification && user.status !== UserStatus.Unverified)
      )
        return null;
      if (
        purpose === TokenPurpose.Reset &&
        !(await this.repository.identity(user._id, IdentityProvider.Password, tx))
      )
        return null;
      if (!(await this.users.fence(user, tx, false))) return null;
      return { user, token: await this.tokens.action(user, purpose, browser, tx) };
    });
    if (delivery)
      await this.mail.send(
        delivery.user.emailNormalized,
        delivery.user.displayName,
        delivery.token,
        purpose === TokenPurpose.Verification ? 'verification' : 'reset',
      );
    return accepted();
  }
  async verify(raw: string, browser: string, password?: string) {
    if (!validToken(raw)) invalidAuthToken();
    const initial = await this.repository.token(digest(raw), TokenPurpose.Verification);
    if (!initial?.userId) invalidAuthToken();
    let credentialHash: string | undefined;
    if (!sameSecret(initial.browserHash, digest(browser))) {
      const credential = await this.repository.identity(initial.userId, IdentityProvider.Password);
      if (
        !password ||
        !credential?.passwordHash ||
        !(await this.passwords.verify(credential.passwordHash, password))
      )
        throw new ForbiddenException({
          code: 'VERIFICATION_PROOF_REQUIRED',
          message: 'Confirm in the requesting browser, or provide the account password.',
        });
      credentialHash = credential.passwordHash;
    }
    await this.repository.transaction(async (tx) => {
      const token = await this.repository.token(digest(raw), TokenPurpose.Verification, tx);
      if (!token?.userId) invalidAuthToken();
      const user = await this.users.byId(token.userId, tx);
      if (
        !user ||
        user.status !== UserStatus.Unverified ||
        user.credentialVersion !== token.credentialVersion
      )
        invalidAuthToken();
      if (
        credentialHash &&
        (await this.repository.identity(user._id, IdentityProvider.Password, tx))?.passwordHash !==
          credentialHash
      )
        invalidAuthToken();
      if (
        !(await this.repository.consume(token, tx)).modifiedCount ||
        !(await this.users.verify(user, this.clock.now(), tx)).modifiedCount
      )
        invalidAuthToken();
      await this.repository.invalidate(user._id, TokenPurpose.Verification, tx);
      await this.workspaces.ensurePersonal(user._id, tx);
    });
    this.events.record('email_verified', initial.userId.toString());
    return { verified: true };
  }
  async reset(raw: string, password: string, confirmation: string) {
    validatePassword(password, confirmation);
    if (!validToken(raw)) invalidAuthToken();
    if (!(await this.repository.token(digest(raw), TokenPurpose.Reset))) invalidAuthToken();
    const hash = await this.passwords.hash(password);
    await this.repository.transaction(async (tx) => {
      const token = await this.repository.token(digest(raw), TokenPurpose.Reset, tx);
      if (!token?.userId) invalidAuthToken();
      const user = await this.users.byId(token.userId, tx);
      if (
        !user ||
        user.status === UserStatus.Disabled ||
        user.credentialVersion !== token.credentialVersion
      )
        invalidAuthToken();
      const identity = await this.repository.identity(user._id, IdentityProvider.Password, tx);
      if (
        !identity ||
        !(await this.users.changeCredentialVersion(user, tx)).modifiedCount ||
        !(await this.repository.consume(token, tx)).modifiedCount
      )
        invalidAuthToken();
      await this.repository.replacePassword(identity._id, hash, tx);
      await this.repository.invalidate(user._id, TokenPurpose.Reset, tx);
      await this.repository.invalidate(user._id, TokenPurpose.Verification, tx);
      await this.repository.revoke(user._id, undefined, tx);
    });
    this.events.record('password_reset');
    return { reset: true, signInRequired: true };
  }
  async reauthenticate(context: AuthenticatedIdentity, password: string) {
    const credential = await this.repository.identity(
      new Types.ObjectId(context.userId),
      IdentityProvider.Password,
    );
    if (!(await this.passwords.verify(credential?.passwordHash, password))) invalidLogin();
    await this.repository.transaction(async (tx) => {
      const { user, row } = await this.sessions.validateInside(context, tx);
      if (
        (await this.repository.identity(user._id, IdentityProvider.Password, tx))?.passwordHash !==
        credential?.passwordHash
      )
        invalidLogin();
      await this.repository.reauthenticateSession(row._id, this.clock.now(), tx);
    });
    return { reauthenticated: true };
  }
}
