import type { Types } from 'mongoose';
import type { UserStatus } from '../enums/user-status.enum';
export interface UserRecord {
  _id: Types.ObjectId;
  emailNormalized: string;
  displayName: string;
  status: UserStatus;
  emailVerifiedAt: Date | null;
  timezone: string;
  credentialVersion: number;
  authFence: number;
  createdAt: Date;
  updatedAt: Date;
}
export interface PublicUser {
  id: string;
  email: string;
  displayName: string;
  status: UserStatus;
  emailVerifiedAt: string | null;
  timezone: string;
}
