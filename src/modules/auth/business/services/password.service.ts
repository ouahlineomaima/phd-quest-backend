import { BadRequestException, HttpException, Injectable, OnModuleInit } from '@nestjs/common';
import * as argon2 from 'argon2';
import { randomToken } from './auth-crypto';
export const HASH_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
  hashLength: 32,
} as const;
export function validatePassword(value: unknown, confirmation?: unknown): asserts value is string {
  if (
    typeof value !== 'string' ||
    Array.from(value).length < 15 ||
    Array.from(value).length > 128 ||
    Buffer.byteLength(value, 'utf8') > 1024 ||
    Buffer.from(value, 'utf8').toString('utf8') !== value ||
    (confirmation !== undefined && confirmation !== value)
  )
    throw new BadRequestException({
      code: 'PASSWORD_POLICY',
      message:
        'Use 15–128 Unicode characters (at most 1 KiB), and matching confirmation. Passwords are preserved exactly.',
    });
}
@Injectable()
export class PasswordService implements OnModuleInit {
  private active = 0;
  private readonly queue: Array<() => void> = [];
  private dummy = '';
  readonly limit = 2;
  readonly queueLimit = 8;
  peakActive = 0;
  async onModuleInit() {
    this.dummy = await this.hash(randomToken());
  }
  private async bounded<T>(work: () => Promise<T>): Promise<T> {
    if (this.active >= this.limit) {
      if (this.queue.length >= this.queueLimit)
        throw new HttpException(
          { code: 'AUTH_BUSY', message: 'Authentication is busy. Try again shortly.' },
          429,
        );
      await new Promise<void>((resolve) => this.queue.push(resolve));
    } else this.active++;
    this.peakActive = Math.max(this.peakActive, this.active);
    try {
      return await work();
    } finally {
      const next = this.queue.shift();
      if (next) next();
      else this.active--;
    }
  }
  hash(value: string) {
    return this.bounded(() => argon2.hash(value, HASH_OPTIONS));
  }
  verify(hash: string | undefined, value: string) {
    return this.bounded(() => argon2.verify(hash ?? this.dummy, value).catch(() => false));
  }
  needsRehash(hash: string) {
    return argon2.needsRehash(hash, HASH_OPTIONS);
  }
}
