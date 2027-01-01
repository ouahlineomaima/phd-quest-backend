import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection } from 'mongoose';
import type { PersonalChallenge } from '../interfaces/challenge.interface';
@Injectable()
export class ChallengesRepository {
  constructor(@InjectConnection() readonly connection: Connection) {}
  get records() {
    return this.connection.collection<PersonalChallenge>('personal_challenges');
  }
}
