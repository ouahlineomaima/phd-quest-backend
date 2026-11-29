import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import { BadRequestException, Injectable } from '@nestjs/common';
import { AuthSettings } from '../../../../auth/auth-settings';
export const randomToken = () => randomBytes(32).toString('base64url');
export const validToken = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
export const digest = (value: string) => createHash('sha256').update(value).digest('hex');
export function sameSecret(left: unknown, right: unknown): boolean {
  return (
    typeof left === 'string' &&
    typeof right === 'string' &&
    timingSafeEqual(Buffer.from(digest(left), 'hex'), Buffer.from(digest(right), 'hex'))
  );
}
@Injectable()
export class AuthCrypto {
  constructor(private readonly settings: AuthSettings) {}
  seal(value: string, aad: string) {
    const iv = randomBytes(12),
      cipher = createCipheriv(
        'aes-256-gcm',
        Buffer.from(this.settings.value.encryptionKey, 'hex'),
        iv,
      );
    cipher.setAAD(Buffer.from(aad));
    const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
    return [iv, encrypted, cipher.getAuthTag()].map((b) => b.toString('base64url')).join('.');
  }
  open(value: string, aad: string) {
    try {
      const [iv, encrypted, tag] = value.split('.').map((s) => Buffer.from(s, 'base64url'));
      const cipher = createDecipheriv(
        'aes-256-gcm',
        Buffer.from(this.settings.value.encryptionKey, 'hex'),
        iv,
      );
      cipher.setAAD(Buffer.from(aad));
      cipher.setAuthTag(tag);
      return Buffer.concat([cipher.update(encrypted), cipher.final()]).toString('utf8');
    } catch {
      throw new BadRequestException({
        code: 'INVALID_AUTH_TRANSACTION',
        message: 'Authentication transaction is invalid or expired.',
      });
    }
  }
}
