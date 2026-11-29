import { Schema } from 'mongoose';
import { UserStatus } from '../enums/user-status.enum';
import type { UserRecord } from '../interfaces/user.interface';
export const USER_MODEL = 'AuthUser';
export const userSchema = new Schema<UserRecord>(
  {
    emailNormalized: { type: String, required: true, maxlength: 254 },
    displayName: { type: String, required: true, maxlength: 100 },
    status: { type: String, enum: Object.values(UserStatus), required: true },
    emailVerifiedAt: { type: Date, default: null },
    timezone: { type: String, default: 'Africa/Casablanca' },
    credentialVersion: { type: Number, default: 0, min: 0, select: false },
    authFence: { type: Number, default: 0, min: 0, select: false },
  },
  {
    collection: 'auth_users',
    timestamps: true,
    strict: 'throw',
    autoCreate: false,
    autoIndex: false,
  },
);
