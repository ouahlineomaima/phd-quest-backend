import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import { USER_MODEL } from '../models/user.model';
import type { UserRecord, PublicUser } from '../interfaces/user.interface';
import { UserStatus } from '../enums/user-status.enum';
export function publicUser(user: UserRecord): PublicUser {
  return {
    id: user._id.toString(),
    email: user.emailNormalized,
    displayName: user.displayName,
    status: user.status,
    emailVerifiedAt: user.emailVerifiedAt?.toISOString() ?? null,
    timezone: user.timezone,
  };
}
@Injectable()
export class UsersRepository {
  constructor(@InjectModel(USER_MODEL) readonly model: Model<UserRecord>) {}
  rename(id: string, expected: string, displayName: string, session: ClientSession) {
    return this.model
      .findOneAndUpdate(
        { _id: id, displayName: expected, status: UserStatus.Active },
        { $set: { displayName } },
        { session, new: true, runValidators: true },
      )
      .lean()
      .exec();
  }
  byEmail(email: string, session?: ClientSession) {
    return this.model
      .findOne({ emailNormalized: email })
      .select('+credentialVersion +authFence')
      .session(session ?? null)
      .lean()
      .exec();
  }
  byId(id: string | Types.ObjectId, session?: ClientSession) {
    return this.model
      .findById(id)
      .select('+credentialVersion +authFence')
      .session(session ?? null)
      .lean()
      .exec();
  }
  async create(
    emailNormalized: string,
    displayName: string,
    session: ClientSession,
    status = UserStatus.Unverified,
    verifiedAt: Date | null = null,
  ) {
    const [user] = await this.model.create(
      [
        {
          emailNormalized,
          displayName,
          status,
          emailVerifiedAt: verifiedAt,
          credentialVersion: 0,
          authFence: 0,
        },
      ],
      { session },
    );
    return user.toObject();
  }
  fence(user: UserRecord, session: ClientSession, activeOnly = true) {
    return this.model
      .findOneAndUpdate(
        {
          _id: user._id,
          credentialVersion: user.credentialVersion,
          ...(activeOnly
            ? { status: UserStatus.Active, emailVerifiedAt: { $ne: null } }
            : { status: { $ne: UserStatus.Disabled } }),
        },
        { $inc: { authFence: 1 } },
        { session, new: true },
      )
      .select('+credentialVersion +authFence')
      .lean()
      .exec();
  }
  verify(user: UserRecord, at: Date, session: ClientSession) {
    return this.model.updateOne(
      { _id: user._id, status: UserStatus.Unverified, credentialVersion: user.credentialVersion },
      { $set: { status: UserStatus.Active, emailVerifiedAt: at }, $inc: { authFence: 1 } },
      { session },
    );
  }
  changeCredentialVersion(user: UserRecord, session: ClientSession) {
    return this.model.updateOne(
      {
        _id: user._id,
        credentialVersion: user.credentialVersion,
        status: { $ne: UserStatus.Disabled },
      },
      { $inc: { credentialVersion: 1, authFence: 1 } },
      { session },
    );
  }
  disable(id: Types.ObjectId, session: ClientSession) {
    return this.model.updateOne(
      { _id: id },
      { $set: { status: UserStatus.Disabled }, $inc: { credentialVersion: 1, authFence: 1 } },
      { session },
    );
  }
}
