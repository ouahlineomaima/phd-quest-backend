import type { Types } from 'mongoose';
import type { XpSource } from '../enums/xp-source.enum';
export interface XpTransaction {
  workspaceId?: Types.ObjectId;
  userId?: Types.ObjectId;
  sourceType: XpSource;
  sourceId: string;
  amount: number;
  awardedAt: Date;
  description: string;
  metadata: { planId: string; weekId: string; taskId: string };
}
