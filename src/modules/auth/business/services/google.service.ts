import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { isEmail } from 'class-validator';
import * as oidc from 'openid-client';
import { Types } from 'mongoose';
import { AuthClock, AuthSettings } from '../../../../auth/auth-settings';
import { registrationAllowed } from '../../../../auth/registration-policy';
import { AuthenticatedIdentity } from '../../api/contracts/auth-context';
import { AuthRepository } from '../../persistence/repositories/auth.repository';
import { IdentityProvider, TokenPurpose } from '../../persistence/enums/auth.enums';
import { UsersRepository } from '../../../users/persistence/repositories/users.repository';
import { UserStatus } from '../../../users/persistence/enums/user-status.enum';
import { AuthEmailService } from '../../../email/business/services/auth-email';
import { AuthCrypto, digest, randomToken, sameSecret, validToken } from './auth-crypto';
import { AuthTokens, invalidAuthToken } from './token.service';
import { SessionService, invalidSession } from './session.service';
import { canonicalEmail, duplicateKey } from './auth.service';
import { AuthEvents } from './auth-events';
import { AbuseProtection, SecurityLimit } from './abuse-protection.service';

export function googleProfile(claims: Record<string, unknown>) {
  if (
    typeof claims.sub !== 'string' ||
    !claims.sub ||
    claims.sub.length > 255 ||
    typeof claims.email !== 'string' ||
    claims.email.length > 254 ||
    !isEmail(claims.email)
  )
    throw new BadRequestException({
      code: 'OIDC_FAILED',
      message: 'The provider identity could not be verified.',
    });
  const email = canonicalEmail(claims.email),
    domain = email.split('@')[1];
  const verified =
    claims.email_verified === true &&
    (domain === 'gmail.com' ||
      domain === 'googlemail.com' ||
      (typeof claims.hd === 'string' && claims.hd.toLowerCase() === domain));
  const name =
    typeof claims.name === 'string' && claims.name.trim()
      ? claims.name.trim().slice(0, 100)
      : 'Researcher';
  return { subject: claims.sub, email, verified, name };
}
function conflict(): never {
  throw new ConflictException({
    code: 'IDENTITY_CONFLICT',
    message:
      'This identity cannot be connected. Sign in to the existing account and use explicit linking.',
  });
}
@Injectable()
export class GoogleService {
  private configuration?: Promise<oidc.Configuration>;
  constructor(
    private readonly settings: AuthSettings,
    private readonly clock: AuthClock,
    private readonly repository: AuthRepository,
    private readonly users: UsersRepository,
    private readonly sessions: SessionService,
    private readonly crypto: AuthCrypto,
    private readonly tokens: AuthTokens,
    private readonly mail: AuthEmailService,
    private readonly events: AuthEvents,
    private readonly protection: AbuseProtection,
  ) {}
  private provider() {
    const google = this.settings.value.google;
    if (!google)
      throw new ServiceUnavailableException({
        code: 'GOOGLE_DISABLED',
        message: 'Google authentication is not configured.',
      });
    return google;
  }
  private async config() {
    const google = this.provider();
    if (!this.configuration)
      this.configuration = oidc
        .discovery(
          new URL(google.issuer),
          google.clientId,
          { client_secret: google.secret, id_token_signed_response_alg: 'RS256' },
          undefined,
          {
            timeout: 10,
            execute: [
              oidc.enableNonRepudiationChecks,
              ...(this.settings.value.mode === 'auth-test' ? [oidc.allowInsecureRequests] : []),
            ],
          },
        )
        .then((config) => {
          const metadata = config.serverMetadata();
          if (metadata.issuer !== google.issuer) throw new Error('Untrusted issuer');
          for (const endpoint of [
            metadata.authorization_endpoint,
            metadata.token_endpoint,
            metadata.jwks_uri,
          ]) {
            if (!endpoint) throw new Error('Missing provider endpoint');
            const url = new URL(endpoint);
            if (
              this.settings.value.mode === 'auth-test'
                ? url.origin !== new URL(google.issuer).origin
                : url.protocol !== 'https:' ||
                  !['accounts.google.com', 'oauth2.googleapis.com', 'www.googleapis.com'].includes(
                    url.hostname,
                  )
            )
              throw new Error('Untrusted provider endpoint');
          }
          return config;
        })
        .catch(() => {
          this.configuration = undefined;
          throw new ServiceUnavailableException('The identity provider is unavailable.');
        });
    return this.configuration;
  }
  async start(
    browser: string,
    returnPath = '/',
    identity?: AuthenticatedIdentity,
    challengeVerified = false,
  ) {
    if (
      !identity &&
      this.settings.value.security.turnstile.mode === 'required' &&
      !challengeVerified
    )
      throw new ForbiddenException({
        code: 'CHALLENGE_REQUIRED',
        message: 'Complete a fresh security check before Google sign-in.',
      });
    if (!['/', '/auth/complete'].includes(returnPath))
      throw new BadRequestException('Unsupported return path.');
    if (identity) this.sessions.recent(identity);
    const config = await this.config(),
      google = this.provider(),
      state = randomToken(),
      nonce = oidc.randomNonce(),
      verifier = oidc.randomPKCECodeVerifier();
    const challenge = await oidc.calculatePKCECodeChallenge(verifier);
    await this.repository.transaction(async (tx) => {
      if (identity) {
        const { row } = await this.sessions.validateInside(identity, tx);
        this.sessions.recent({ ...identity, reauthenticatedAt: row.reauthenticatedAt });
      }
      await this.repository.newToken(
        {
          purpose: TokenPurpose.Oidc,
          tokenHash: digest(state),
          browserHash: digest(browser),
          nonce,
          verifier: this.crypto.seal(verifier, state),
          intent: identity ? 'link' : 'login',
          userId: identity ? new Types.ObjectId(identity.userId) : undefined,
          authSessionId: identity ? new Types.ObjectId(identity.sessionId) : undefined,
          credentialVersion: identity?.credentialVersion,
          expiresAt: new Date(this.clock.now().getTime() + 600000),
          returnPath,
          ...(challengeVerified ? { challengeVerifiedAt: this.clock.now() } : {}),
          consumedAt: null,
          invalidatedAt: null,
        },
        tx,
      );
    });
    return {
      authorizationUrl: oidc.buildAuthorizationUrl(config, {
        redirect_uri: google.redirect,
        scope: 'openid email profile',
        response_type: 'code',
        state,
        nonce,
        code_challenge: challenge,
        code_challenge_method: 'S256',
        ...(identity ? { prompt: 'select_account' } : {}),
      }).href,
    };
  }
  async callback(query: URLSearchParams, browser: string, sessionToken?: string) {
    const raw = query.get('state');
    if (!validToken(raw) || query.getAll('state').length !== 1) invalidAuthToken();
    const token = await this.repository.transaction(async (tx) => {
      const row = await this.repository.token(digest(raw), TokenPurpose.Oidc, tx);
      if (!row || !sameSecret(row.browserHash, digest(browser))) invalidAuthToken();
      if (
        row.intent !== 'link' &&
        this.settings.value.security.turnstile.mode === 'required' &&
        !row.challengeVerifiedAt
      )
        throw new ForbiddenException({
          code: 'CHALLENGE_REQUIRED',
          message: 'Start Google sign-in again with a fresh security check.',
        });
      if (!(await this.repository.consume(row, tx)).modifiedCount) invalidAuthToken();
      return row;
    });
    try {
      const config = await this.config(),
        google = this.provider(),
        url = new URL(google.redirect);
      url.search = query.toString();
      const result = await oidc.authorizationCodeGrant(config, url, {
        pkceCodeVerifier: this.crypto.open(token.verifier!, raw),
        expectedState: raw,
        expectedNonce: token.nonce,
        idTokenExpected: true,
      });
      const claims = result.claims();
      if (!claims) throw new Error('Missing identity');
      const profile = googleProfile(claims);
      // Prepare only; never reject existing-account login based on admission usage.
      await this.protection.prepareAdmission();
      const context =
        token.intent === 'link'
          ? (await this.sessions.resolve(sessionToken, false)).identity
          : undefined;
      if (
        context &&
        (context.userId !== token.userId?.toString() ||
          context.sessionId !== token.authSessionId?.toString() ||
          context.credentialVersion !== token.credentialVersion)
      )
        invalidSession();
      const outcome = await this.repository.transaction(async (tx) => {
        const external = await this.repository.external(google.issuer, profile.subject, tx);
        if (context) {
          const { user, row } = await this.sessions.validateInside(context, tx);
          this.sessions.recent({ ...context, reauthenticatedAt: row.reauthenticatedAt });
          if (external && !external.userId.equals(user._id)) conflict();
          const existing = await this.repository.identity(user._id, IdentityProvider.Google, tx);
          if (existing && (!external || !existing._id.equals(external._id))) conflict();
          if (!external)
            await this.repository.createIdentity(
              {
                userId: user._id,
                provider: IdentityProvider.Google,
                issuer: google.issuer,
                subject: profile.subject,
              },
              tx,
            );
          return { kind: 'linked' as const };
        }
        let user = external ? await this.users.byId(external.userId, tx) : null;
        if (!external) {
          if (await this.users.byEmail(profile.email, tx)) conflict();
          if (!registrationAllowed(this.settings.value, profile.email))
            throw new ForbiddenException({
              code: 'REGISTRATION_RESTRICTED',
              message: 'New accounts are restricted during the beta.',
            });
          await this.protection.count('registration_attempts', tx);
          await this.protection.admit(tx);
          user = await this.users.create(
            profile.email,
            profile.name,
            tx,
            profile.verified ? UserStatus.Active : UserStatus.Unverified,
            profile.verified ? this.clock.now() : null,
          );
          await this.repository.createIdentity(
            {
              userId: user._id,
              provider: IdentityProvider.Google,
              issuer: google.issuer,
              subject: profile.subject,
            },
            tx,
          );
        }
        if (!user || user.status === UserStatus.Disabled) invalidSession();
        if (user.status !== UserStatus.Active || !user.emailVerifiedAt) {
          if (!(await this.users.fence(user, tx, false))) invalidSession();
          return {
            kind: 'verification' as const,
            admitted: !external,
            user,
            token: await this.tokens.action(user, TokenPurpose.Verification, browser, tx),
          };
        }
        return {
          kind: 'session' as const,
          admitted: !external,
          session: await this.sessions.issue(user, tx),
        };
      });
      if (outcome.kind !== 'linked' && outcome.admitted)
        this.protection.logCommitted('registration_admissions');
      if (outcome.kind === 'verification') {
        await this.mail.send(
          outcome.user.emailNormalized,
          outcome.user.displayName,
          outcome.token,
          'verification',
        );
        return { verificationRequired: true };
      }
      if (outcome.kind === 'linked') {
        this.events.record('identity_linked', context?.userId);
        return { linked: true };
      }
      this.events.record('login_success', outcome.session.user.id);
      return { session: outcome.session };
    } catch (error) {
      if (error instanceof SecurityLimit) {
        await this.protection.count('registration_attempts');
        await this.protection.count('registration_rejections');
        throw error;
      }
      if (duplicateKey(error)) conflict();
      if (error instanceof ConflictException || error instanceof ForbiddenException) throw error;
      this.events.record('provider_failed');
      throw new BadRequestException({
        code: 'OIDC_FAILED',
        message: 'Google authentication could not be completed. Start again.',
      });
    }
  }
}
