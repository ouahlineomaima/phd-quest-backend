import { workspaceOwnership } from '../../../../database/research-scope';
import { Schema } from 'mongoose';
import { Priority, TaskStatus } from '../enums/task.enums';
import type {
  StoredTask,
  WeeklyPlanRecord,
  WeeklyObjective,
  WeeklyReview,
  WeeklyReviewSummary,
} from '../interfaces/weekly-plan.interface';

export const WEEKLY_PLAN_MODEL = 'WeeklyPlan';
const taskSchema = new Schema<StoredTask>(
  {
    id: { type: String, required: true, match: /^[a-z0-9][a-z0-9_-]{0,63}$/ },
    date: { type: String, required: true },
    title: { type: String, required: true, maxlength: 160 },
    description: { type: String, maxlength: 2000 },
    objectiveId: { type: String, default: undefined },
    estimatedMinutes: { type: Number, required: true, min: 1, max: 1440 },
    xpReward: { type: Number, required: true, min: 0, max: 1000 },
    priority: { type: String, required: true, enum: Object.values(Priority) },
    isOptional: { type: Boolean, required: true },
    deliverable: { type: String, required: true, maxlength: 500 },
    actualMinutes: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: Object.values(TaskStatus), default: TaskStatus.Pending },
    completedAt: { type: Date, default: null },
    firstCompletedAt: { type: Date, default: null },
    // Embedded tasks have stable application IDs, not independent Mongoose versions.
    // Disabling the unused version key also keeps transaction rollback from writing
    // an unknown __v field into a strict embedded schema.
  },
  { _id: false, versionKey: false, strict: 'throw' },
);

const objectiveSchema = new Schema<WeeklyObjective>(
  {
    id: { type: String, required: true, match: /^[a-z0-9][a-z0-9_-]{0,63}$/ },
    title: { type: String, required: true, maxlength: 300 },
    description: { type: String, maxlength: 2000, default: '' },
    deliverable: { type: String, maxlength: 500, default: '' },
    goalId: { type: String, default: null },
    validatedAt: { type: Date, default: null },
    firstValidatedAt: { type: Date, default: null },
    importKey: String,
  },
  { _id: false, versionKey: false, strict: 'throw' },
);

const reviewSummarySchema = new Schema<WeeklyReviewSummary>(
  Object.fromEntries(
    [
      'totalTasks',
      'completedTasks',
      'earnedXp',
      'totalGoals',
      'validatedGoals',
      'estimatedMinutes',
      'actualMinutes',
      'activeDays',
    ].map((key) => [key, { type: Number, required: true, min: 0 }]),
  ),
  { _id: false, versionKey: false, strict: 'throw' },
);
const reviewSchema = new Schema<WeeklyReview>(
  {
    revision: { type: Number, required: true, min: 1 },
    status: { type: String, required: true, enum: ['draft', 'completed'] },
    reflections: {
      type: new Schema(
        Object.fromEntries(
          ['wentWell', 'challenges', 'learned', 'estimates', 'improvements'].map((key) => [
            key,
            { type: String, default: '', maxlength: 2000 },
          ]),
        ),
        { _id: false, versionKey: false, strict: 'throw' },
      ),
      required: true,
    },
    satisfaction: { type: Number, min: 1, max: 5, default: null },
    createdAt: { type: Date, required: true },
    updatedAt: { type: Date, required: true },
    completedAt: { type: Date, default: null },
    snapshot: { type: reviewSummarySchema, default: null },
  },
  { _id: false, versionKey: false, strict: 'throw' },
);
export const weeklyPlanSchema = new Schema<WeeklyPlanRecord>(
  {
    workspaceId: workspaceOwnership,
    schemaVersion: { type: Number, required: true, enum: [1] },
    weekId: { type: String, required: true },
    startDate: { type: String, required: true },
    endDate: { type: String, required: true },
    title: { type: String, required: true, maxlength: 160 },
    objectives: { type: [String], required: true },
    tasks: { type: [taskSchema], required: true },
    notes: { type: String, maxlength: 5000 },
    capacityMinutes: { type: Number, min: 0, max: 10080 },
    phase: { type: String, maxlength: 160 },
    theme: { type: String, maxlength: 300 },
    objectiveDetails: { type: [objectiveSchema], default: undefined },
    retiredTaskIds: { type: [String], default: undefined },
    editVersion: String,
    review: { type: reviewSchema, default: undefined },
    goalMigrationVersion: { type: Number, enum: [1] },
    importedGoalMappings: {
      type: [
        new Schema(
          { sourceId: { type: String, required: true }, goalId: { type: String, required: true } },
          { _id: false, strict: 'throw' },
        ),
      ],
      default: undefined,
    },
    objectiveGoalMappings: {
      type: [new Schema({ objectiveId: String, goalId: String }, { _id: false, strict: 'throw' })],
      default: undefined,
    },
  },
  {
    collection: 'weekly_plans',
    timestamps: true,
    strict: 'throw',
    autoCreate: false,
    autoIndex: false,
  },
);
