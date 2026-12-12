import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection } from 'mongoose';
import type { ClientSession } from 'mongoose';
import { AuthClock } from '../../../../auth/auth-settings';
import { SECURITY_COLLECTION } from '../models/security-control';
import type { SecurityControl } from '../models/security-control';

@Injectable()
export class AbuseRepository {
  constructor(
    @InjectConnection() readonly connection: Connection,
    readonly clock: AuthClock,
  ) {}
  get records() {
    return this.connection.collection<SecurityControl>(SECURITY_COLLECTION);
  }
  async transaction<T>(work: (session: ClientSession) => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.connection.transaction(work, {
          readConcern: { level: 'snapshot' },
          writeConcern: { w: 'majority' },
          maxCommitTimeMS: 10000,
        });
      } catch (error) {
        if (
          attempt < 2 &&
          error &&
          typeof error === 'object' &&
          'code' in error &&
          error.code === 11000
        )
          continue;
        throw error;
      }
    }
  }
  async bucket(id: string, expiresAt: Date, session?: ClientSession, total = 0, normal = 0) {
    await this.records.updateOne(
      { _id: id },
      { $setOnInsert: { kind: 'budget', total, normal, expiresAt } },
      { upsert: true, session },
    );
  }
}
