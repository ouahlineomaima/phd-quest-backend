import {
  BadRequestException,
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Schema, Types } from 'mongoose';
import type { ClientSession } from 'mongoose';
import type { WorkspaceContext } from '../modules/workspaces/api/contracts/workspace-context';
import { knownPermission, permissionsFor } from '../modules/workspaces/business/permissions';
import type { WorkspacePermission } from '../modules/workspaces/business/permissions';
export type ResearchContext = WorkspaceContext;
export const CORE_COLLECTIONS = [
  'weekly_plans',
  'goals',
  'roadmap_levels',
  'roadmap_state',
  'research_skills',
  'skill_categories',
  'skill_tree_state',
  'supervisors',
  'supervisor_meetings',
  'resource_categories',
  'resources',
  'resource_links',
  '_application_control',
] as const;
export const ACTIVITY_COLLECTIONS = [
  'focus_sessions',
  'xp_transactions',
  'daily_activity',
  'achievements',
] as const;
export const workspaceOwnership = { type: Schema.Types.ObjectId, required: true, immutable: true };
export function missingResearchScope(): never {
  throw new ForbiddenException({
    code: 'RESEARCH_SCOPE_REQUIRED',
    message: 'A trusted research workspace is required.',
  });
}
export function requireResearchScope(context: ResearchContext | undefined): ResearchContext {
  if (
    !context ||
    !Types.ObjectId.isValid(context.workspaceId) ||
    !Types.ObjectId.isValid(context.userId) ||
    context.identity?.userId !== context.userId ||
    !Types.ObjectId.isValid(context.identity.sessionId)
  )
    missingResearchScope();
  return context;
}
export function researchFilter(context: ResearchContext, query: Record<string, unknown> = {}) {
  return {
    $and: [{ workspaceId: new Types.ObjectId(requireResearchScope(context).workspaceId) }, query],
  };
}
export function researchActivityFilter(
  context: ResearchContext,
  query: Record<string, unknown> = {},
) {
  return {
    $and: [
      {
        workspaceId: new Types.ObjectId(requireResearchScope(context).workspaceId),
        userId: new Types.ObjectId(context.userId),
      },
      query,
    ],
  };
}
export function researchFields<T extends object>(context: ResearchContext, input: T) {
  const fields = { ...input } as T & { workspaceId?: unknown; userId?: unknown };
  delete fields.workspaceId;
  delete fields.userId;
  return { ...fields, workspaceId: new Types.ObjectId(requireResearchScope(context).workspaceId) };
}
export const userOwnership = { type: Schema.Types.ObjectId, required: true, immutable: true };
export function researchActivityFields<T extends object>(context: ResearchContext, input: T) {
  return { ...researchFields(context, input), userId: new Types.ObjectId(context.userId) };
}
export function researchPublicRecord<T extends object>(record: T) {
  const result = { ...record } as T & { workspaceId?: unknown; userId?: unknown; __v?: unknown };
  delete result.workspaceId;
  delete result.userId;
  delete result.__v;
  return result;
}
export function researchChanges<T extends object>(input: T): T {
  for (const key of Object.keys(input)) {
    if (key.startsWith('$') || key.split('.').some((p) => p === 'workspaceId' || p === 'userId'))
      throw new BadRequestException('Ownership fields cannot be changed.');
  }
  return input;
}
export function requireResearchPermissions(
  context: ResearchContext,
  required: readonly WorkspacePermission[],
) {
  requireResearchScope(context);
  const allowed = permissionsFor(context.workspace.type, context.role);
  if (
    !required.length ||
    !required.every(
      (p) => knownPermission(p) && allowed.includes(p) && context.permissions.includes(p),
    )
  )
    throw new ForbiddenException({
      code: 'WORKSPACE_PERMISSION_DENIED',
      message: 'The required workspace permission is unavailable.',
    });
}
export function requireResearchTransaction(session: ClientSession | undefined) {
  if (!session?.inTransaction())
    throw new ForbiddenException('A guarded research transaction is required.');
}
export function deferredResearchOperation(mission = 2): never {
  throw new ServiceUnavailableException({
    code: 'RESEARCH_OPERATION_DEFERRED',
    message: 'This operation is unavailable until its research dependencies are isolated.',
    details: { mission },
  });
}
// Void guard keeps preserved deferred business bodies type-checkable; it always rejects.
export function researchMissionGate(mission = 2): void {
  deferredResearchOperation(mission);
}
