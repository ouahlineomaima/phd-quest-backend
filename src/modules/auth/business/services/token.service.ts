import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { ClientSession } from 'mongoose';
import { AuthClock, DAY } from '../../../../auth/auth-settings';
import type { UserRecord } from '../../../users/persistence/interfaces/user.interface';
import { AuthRepository } from '../../persistence/repositories/auth.repository';
import { TokenPurpose } from '../../persistence/enums/auth.enums';
import { digest, randomToken, validToken, sameSecret } from './auth-crypto';
export function invalidAuthToken(): never {
  throw new BadRequestException({
    code: 'INVALID_AUTH_TOKEN',
    message: 'The action token is invalid, expired or already used.',
  });
}
@Injectable()
export class AuthTokens {
  constructor(
    private readonly repository: AuthRepository,
    private readonly clock: AuthClock,
  ) {}
  async flow(browser: string) {
    const token = randomToken(),
      csrf = randomToken();
    await this.repository.transaction((tx) =>
      this.repository.newToken(
        {
          purpose: TokenPurpose.Flow,
          tokenHash: digest(token),
          browserHash: digest(browser),
          csrfHash: digest(csrf),
          expiresAt: new Date(this.clock.now().getTime() + 10 * 60000),
          consumedAt: null,
          invalidatedAt: null,
        },
        tx,
      ),
    );
    return { token, csrf };
  }
  async validateFlow(token: unknown, csrf: unknown, browser: unknown) {
    if (!validToken(token) || !validToken(csrf) || !validToken(browser))
      throw new ForbiddenException({
        code: 'CSRF_REQUIRED',
        message: 'Start a fresh authentication flow.',
      });
    const row = await this.repository.token(digest(token), TokenPurpose.Flow);
    if (
      !row ||
      !sameSecret(row.browserHash, digest(browser)) ||
      !sameSecret(row.csrfHash, digest(csrf))
    )
      throw new ForbiddenException({
        code: 'CSRF_REQUIRED',
        message: 'Start a fresh authentication flow.',
      });
  }
  async consumeFlow(token: unknown) {
    if (validToken(token))
      await this.repository.transaction(async (tx) => {
        const row = await this.repository.token(digest(token), TokenPurpose.Flow, tx);
        if (row) await this.repository.consume(row, tx);
      });
  }
  async action(
    user: UserRecord,
    purpose: TokenPurpose.Verification | TokenPurpose.Reset,
    browser: string,
    tx: ClientSession,
  ) {
    const raw = randomToken();
    await this.repository.invalidate(user._id, purpose, tx);
    await this.repository.newToken(
      {
        purpose,
        tokenHash: digest(raw),
        userId: user._id,
        credentialVersion: user.credentialVersion,
        browserHash: digest(browser),
        expiresAt: new Date(
          this.clock.now().getTime() + (purpose === TokenPurpose.Verification ? DAY : 30 * 60000),
        ),
        consumedAt: null,
        invalidatedAt: null,
      },
      tx,
    );
    return raw;
  }
}
