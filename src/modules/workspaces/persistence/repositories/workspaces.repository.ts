import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import { WORKSPACE_MODEL, MEMBERSHIP_MODEL } from '../models/workspace.model';
import { WorkspaceType, WorkspaceRole, WorkspaceMembershipStatus } from '../enums/workspace.enums';
import type { WorkspaceRecord, MembershipRecord } from '../interfaces/workspace.interface';
@Injectable()
export class WorkspacesRepository {
  rename(
    workspaceId: string,
    userId: string,
    expected: string,
    name: string,
    session: ClientSession,
  ) {
    return this.workspaces
      .findOneAndUpdate(
        { _id: workspaceId, createdBy: userId, type: WorkspaceType.PERSONAL, name: expected },
        { $set: { name } },
        { session, new: true, runValidators: true },
      )
      .lean()
      .exec();
  }
  fenceAuthorization(workspaceId: string, userId: string, session: ClientSession) {
    return this.memberships.updateOne(
      { workspaceId, userId, role: WorkspaceRole.OWNER, status: WorkspaceMembershipStatus.ACTIVE },
      { $inc: { authorizationFence: 1 } },
      { session },
    );
  }
  constructor(
    @InjectModel(WORKSPACE_MODEL) readonly workspaces: Model<WorkspaceRecord>,
    @InjectModel(MEMBERSHIP_MODEL) readonly memberships: Model<MembershipRecord>,
  ) {}
  // Called only after the auth repository verifies the isolated DB and owner marker.
  async initializeIndexes() {
    await this.workspaces.createCollection();
    await this.memberships.createCollection();
    await this.workspaces.collection.createIndex(
      { createdBy: 1 },
      {
        name: 'personal_workspace_creator_unique',
        unique: true,
        partialFilterExpression: { type: WorkspaceType.PERSONAL },
      },
    );
    await this.memberships.collection.createIndex(
      { workspaceId: 1, userId: 1 },
      { name: 'workspace_member_unique', unique: true },
    );
    await this.memberships.collection.createIndex(
      { userId: 1 },
      { name: 'workspace_memberships_user' },
    );
  }
  personal(userId: Types.ObjectId, session?: ClientSession) {
    return this.workspaces
      .findOne({ createdBy: userId, type: WorkspaceType.PERSONAL })
      .session(session ?? null)
      .lean()
      .exec();
  }
  async hasMembership(userId: Types.ObjectId, session: ClientSession) {
    return !!(await this.memberships.exists({ userId }).session(session));
  }
  relatedMemberships(workspaceId: Types.ObjectId, userId: Types.ObjectId, session?: ClientSession) {
    return this.memberships
      .find({ $or: [{ workspaceId }, { userId }] })
      .limit(2)
      .session(session ?? null)
      .lean()
      .exec();
  }
  async createPersonal(userId: Types.ObjectId, name: string, session: ClientSession) {
    const [workspace] = await this.workspaces.create(
      [{ name, type: WorkspaceType.PERSONAL, createdBy: userId }],
      { session },
    );
    await this.memberships.create(
      [
        {
          workspaceId: workspace._id,
          userId,
          role: WorkspaceRole.OWNER,
          status: WorkspaceMembershipStatus.ACTIVE,
        },
      ],
      { session },
    );
    return workspace.toObject();
  }
}
