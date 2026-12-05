import { workspaceOwnership } from '../../../../database/research-scope';
import { GoalStatus, GoalType } from '../enums/goal.enums';
import { Schema } from 'mongoose';
import type { GoalRecord } from '../interfaces/goal.interface';
export const GOAL_MODEL = 'Goal';
export const goalSchema = new Schema<GoalRecord>(
  {
    workspaceId: workspaceOwnership,
    linkedTaskIds: { type: [String], default: undefined },
    scope: { type: String, enum: Object.values(GoalType) },
    legacyValidationOnly: Boolean,
    firstNativeCompletedAt: Date,
    weekId: String,
    month: String,
    deliverable: { type: String, maxlength: 500 },
    migrationSources: {
      type: [
        new Schema(
          {
            planId: String,
            weekId: String,
            objectiveId: String,
            title: String,
            description: String,
            deliverable: String,
            validatedAt: String,
            firstValidatedAt: String,
            originalGoalId: String,
            taskIds: [String],
            importKey: String,
          },
          { _id: false, strict: 'throw' },
        ),
      ],
      default: undefined,
    },
    title: { type: String, required: true, maxlength: 300 },
    description: { type: String, default: '', maxlength: 2000 },
    type: { type: String, required: true, enum: Object.values(GoalType) },
    status: { type: String, default: GoalStatus.Active, enum: Object.values(GoalStatus) },
    targetDate: { type: String, default: null },
    relatedWeekId: { type: String, default: null },
    relatedRoadmapLevelId: { type: String, default: undefined },
    relatedRoadmapLevel: { type: Number, default: null, min: 0, max: 1000000000 },
    completedAt: { type: Date, default: null },
    firstCompletedAt: { type: Date, default: null },
  },
  { collection: 'goals', timestamps: true, autoIndex: false, autoCreate: false },
);
