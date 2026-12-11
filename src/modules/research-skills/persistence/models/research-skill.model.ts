import { workspaceOwnership } from '../../../../database/research-scope';
import { randomUUID } from 'node:crypto';
import { Schema } from 'mongoose';
import type { CategoryRecord, SkillRecord, StateRecord } from '../interfaces/skill.interface';
import {
  SKILL_ICONS,
  SKILL_COLORS,
  SOURCE_TYPES,
  SkillLevel,
  SKILL_LEVEL_VALUES,
  EvidenceType,
} from '../enums/skill.enums';
export const SKILL_CATEGORY_MODEL = 'SkillCategory',
  RESEARCH_SKILL_MODEL = 'ResearchSkill',
  SKILL_TREE_STATE_MODEL = 'SkillTreeState';
const options = { timestamps: true, autoCreate: false, autoIndex: false };
export const skillCategorySchema = new Schema<CategoryRecord>(
  {
    workspaceId: workspaceOwnership,
    editVersion: { type: String, default: randomUUID },
    name: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, default: '', maxlength: 5000 },
    icon: { type: String, enum: SKILL_ICONS, default: 'book' },
    color: { type: String, enum: SKILL_COLORS, default: 'purple' },
    sortOrder: { type: Number, default: 0, min: 0, max: 100000 },
    archivedAt: { type: Date, default: null },
  },
  { ...options, collection: 'skill_categories' },
);
const association = new Schema(
  {
    levelId: { type: String },
    checkpointIdentity: { type: String },
    sourceType: { type: String, required: true, enum: SOURCE_TYPES },
    sourceId: { type: String, required: true, maxlength: 150 },
    targetLevel: { type: Number, default: null, min: 1, max: 4 },
  },
  { _id: false },
);
const evidence = new Schema(
  {
    id: { type: String, required: true },
    title: { type: String, required: true, maxlength: 160 },
    type: { type: String, required: true, enum: Object.values(EvidenceType) },
    description: { type: String, default: '', maxlength: 5000 },
    url: { type: String, default: null, maxlength: 2048 },
    createdAt: { type: Date, required: true },
    updatedAt: { type: Date, required: true },
  },
  { _id: false },
);
const history = new Schema(
  {
    id: { type: String, required: true },
    fromLevel: { type: Number, required: true, min: 0, max: 4 },
    toLevel: { type: Number, required: true, min: 0, max: 4 },
    changedAt: { type: Date, required: true },
    justification: { type: String, default: '', maxlength: 2000 },
  },
  { _id: false },
);
export const researchSkillSchema = new Schema<SkillRecord>(
  {
    workspaceId: workspaceOwnership,
    editVersion: { type: String, default: randomUUID },
    categoryId: { type: String, required: true },
    name: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, default: '', maxlength: 5000 },
    proficiency: { type: Number, default: SkillLevel.NotStarted, enum: SKILL_LEVEL_VALUES },
    prerequisiteIds: { type: [String], default: [] },
    associations: { type: [association], default: [] },
    evidence: { type: [evidence], default: [] },
    proficiencyHistory: { type: [history], default: [] },
    sortOrder: { type: Number, default: 0, min: 0, max: 100000 },
    archivedAt: { type: Date, default: null },
  },
  { ...options, collection: 'research_skills' },
);
export const skillTreeStateSchema = new Schema<StateRecord>(
  { workspaceId: workspaceOwnership, initializedAt: { type: Date, required: true } },
  { ...options, collection: 'skill_tree_state' },
);
