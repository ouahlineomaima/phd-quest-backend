import { Schema } from 'mongoose';
import { WorkspaceType, WorkspaceRole, WorkspaceMembershipStatus } from '../enums/workspace.enums';
import type { WorkspaceRecord, MembershipRecord } from '../interfaces/workspace.interface';
export const WORKSPACE_MODEL = 'PersonalWorkspace',
  MEMBERSHIP_MODEL = 'WorkspaceMembership';
export const WORKSPACE_COLLECTIONS = ['workspaces', 'workspace_memberships'] as const;
const options = { timestamps: true, strict: 'throw' as const, autoCreate: false, autoIndex: false };
export const workspaceSchema = new Schema<WorkspaceRecord>(
  {
    name: { type: String, required: true, minlength: 11, maxlength: 110 },
    type: { type: String, enum: Object.values(WorkspaceType), required: true, immutable: true },
    createdBy: { type: Schema.Types.ObjectId, required: true, immutable: true },
  },
  { ...options, collection: 'workspaces' },
);
export const membershipSchema = new Schema<MembershipRecord>(
  {
    authorizationFence: { type: Number, default: 0, select: false },
    workspaceId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    userId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    role: { type: String, enum: Object.values(WorkspaceRole), required: true },
    status: { type: String, enum: Object.values(WorkspaceMembershipStatus), required: true },
  },
  { ...options, collection: 'workspace_memberships' },
);
