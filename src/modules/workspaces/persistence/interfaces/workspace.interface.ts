import type { Types } from 'mongoose';
import type {
  WorkspaceType,
  WorkspaceRole,
  WorkspaceMembershipStatus,
} from '../enums/workspace.enums';
export interface WorkspaceRecord {
  _id: Types.ObjectId;
  name: string;
  type: WorkspaceType;
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}
export interface MembershipRecord {
  authorizationFence?: number;
  _id: Types.ObjectId;
  workspaceId: Types.ObjectId;
  userId: Types.ObjectId;
  role: WorkspaceRole;
  status: WorkspaceMembershipStatus;
  createdAt: Date;
  updatedAt: Date;
}
