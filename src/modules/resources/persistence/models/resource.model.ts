import { randomUUID } from 'node:crypto';
import { Schema } from 'mongoose';
import { workspaceOwnership } from '../../../../database/research-scope';
import {
  DEFAULT_RESOURCE_CATEGORIES,
  RESOURCE_COLORS,
  RESOURCE_ICONS,
  RESOURCE_TARGETS,
} from '../enums/resource.enums';
import type {
  ResourceCategory,
  ResourceLink,
  ResourceRecord,
} from '../interfaces/resource.interface';
export const RESOURCE_CATEGORY_MODEL = 'ResourceCategory';
export const RESOURCE_MODEL = 'Resource';
export const RESOURCE_LINK_MODEL = 'ResourceLink';
const options = { strict: 'throw' as const, autoCreate: false, autoIndex: false };
const identity = {
  workspaceId: workspaceOwnership,
  editVersion: { type: String, default: randomUUID },
};
const archivedAt = { type: Date, default: null };
export const resourceCategorySchema = new Schema<ResourceCategory>(
  {
    ...identity,
    name: { type: String, required: true, trim: true, maxlength: 160 },
    nameKey: { type: String, required: true, maxlength: 160 },
    defaultKey: {
      type: String,
      immutable: true,
      enum: DEFAULT_RESOURCE_CATEGORIES.map((item) => item.defaultKey),
    },
    icon: { type: String, required: true, enum: RESOURCE_ICONS },
    color: { type: String, required: true, enum: RESOURCE_COLORS },
    sortOrder: { type: Number, required: true, min: 0, max: 100000 },
    archivedAt,
  },
  { ...options, timestamps: true, collection: 'resource_categories' },
);
export const resourceSchema = new Schema<ResourceRecord>(
  {
    ...identity,
    categoryId: { type: String, required: true, match: /^[a-f0-9]{24}$/ },
    title: { type: String, required: true, trim: true, maxlength: 240 },
    url: { type: String, required: true, maxlength: 4096 },
    normalizedUrl: { type: String, required: true, maxlength: 4096 },
    provider: { type: String, required: true, trim: true, maxlength: 80 },
    description: { type: String, default: '', maxlength: 5000 },
    archivedAt,
  },
  { ...options, timestamps: true, collection: 'resources' },
);
export const resourceLinkSchema = new Schema<ResourceLink>(
  {
    workspaceId: workspaceOwnership,
    resourceId: { type: String, required: true, match: /^[a-f0-9]{24}$/ },
    targetType: { type: String, required: true, enum: RESOURCE_TARGETS },
    targetRef: { type: String, required: true, maxlength: 100 },
    createdAt: { type: Date, required: true },
  },
  { ...options, collection: 'resource_links' },
);
export const RESOURCE_MODELS = [
  { name: RESOURCE_CATEGORY_MODEL, schema: resourceCategorySchema },
  { name: RESOURCE_MODEL, schema: resourceSchema },
  { name: RESOURCE_LINK_MODEL, schema: resourceLinkSchema },
];
export const RESOURCE_INDEXES = [
  {
    collection: 'resource_categories',
    key: { workspaceId: 1, nameKey: 1 },
    options: { unique: true, name: 'resource_category_name_unique' },
  },
  {
    collection: 'resource_categories',
    key: { workspaceId: 1, defaultKey: 1 },
    options: {
      unique: true,
      name: 'resource_category_default_unique',
      partialFilterExpression: { defaultKey: { $type: 'string' } },
    },
  },
  {
    collection: 'resource_categories',
    key: { workspaceId: 1, archivedAt: 1, sortOrder: 1, _id: 1 },
    options: { name: 'resource_categories_order' },
  },
  {
    collection: 'resources',
    key: { workspaceId: 1, normalizedUrl: 1 },
    options: { unique: true, name: 'resource_url_unique' },
  },
  {
    collection: 'resources',
    key: { workspaceId: 1, archivedAt: 1, updatedAt: -1, _id: -1 },
    options: { name: 'resources_updated' },
  },
  {
    collection: 'resources',
    key: { workspaceId: 1, categoryId: 1, archivedAt: 1, updatedAt: -1, _id: -1 },
    options: { name: 'resources_category' },
  },
  {
    collection: 'resource_links',
    key: { workspaceId: 1, resourceId: 1, targetType: 1, targetRef: 1 },
    options: { unique: true, name: 'resource_target_unique' },
  },
  {
    collection: 'resources',
    key: { workspaceId: 1, provider: 1, archivedAt: 1, updatedAt: -1, _id: -1 },
    options: { name: 'resources_provider' },
  },
  {
    collection: 'resources',
    key: { workspaceId: 1, archivedAt: 1, title: 1, _id: 1 },
    options: { name: 'resources_title' },
  },
  {
    collection: 'resources',
    key: { workspaceId: 1, archivedAt: 1, createdAt: -1, _id: -1 },
    options: { name: 'resources_created' },
  },
  {
    collection: 'resource_links',
    key: { workspaceId: 1, targetType: 1, targetRef: 1, createdAt: -1, _id: -1 },
    options: { name: 'resources_by_target' },
  },
  {
    collection: 'resource_links',
    key: { workspaceId: 1, resourceId: 1, createdAt: -1, _id: -1 },
    options: { name: 'resource_links_recent' },
  },
] as const;
