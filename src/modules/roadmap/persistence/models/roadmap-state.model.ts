import { Schema } from 'mongoose';
import { workspaceOwnership } from '../../../../database/research-scope';
import type { RoadmapState } from '../interfaces/roadmap-state.interface';
export const ROADMAP_STATE_MODEL = 'RoadmapState';
export const roadmapStateSchema = new Schema<RoadmapState>(
  {
    workspaceId: workspaceOwnership,
    modelVersion: { type: Number, required: true, enum: [2] },
    nextLevelNumber: { type: Number, required: true, min: 1, max: 1000000000 },
    years: [
      {
        _id: false,
        id: { type: String, required: true },
        title: { type: String, required: true, maxlength: 160 },
        order: { type: Number, required: true, min: 1 },
      },
    ],
  },
  { collection: 'roadmap_state', autoCreate: false, autoIndex: false, strict: 'throw' },
);
