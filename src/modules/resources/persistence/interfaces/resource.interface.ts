import type { Types } from 'mongoose';
import type { ResourceTarget } from '../enums/resource.enums';
interface OwnedRecord {
  _id: Types.ObjectId;
  workspaceId: Types.ObjectId;
  createdAt: Date;
}
export interface ResourceCategory extends OwnedRecord {
  editVersion: string;
  name: string;
  nameKey: string;
  defaultKey?: string;
  icon: string;
  color: string;
  sortOrder: number;
  archivedAt: Date | null;
  updatedAt: Date;
}
export interface ResourceRecord extends OwnedRecord {
  editVersion: string;
  categoryId: string;
  title: string;
  url: string;
  normalizedUrl: string;
  provider: string;
  description: string;
  archivedAt: Date | null;
  updatedAt: Date;
}
export interface ResourceLink extends OwnedRecord {
  resourceId: string;
  targetType: ResourceTarget;
  targetRef: string;
}
export interface ResourceTargetRef {
  targetType: ResourceTarget;
  targetRef: string;
}
