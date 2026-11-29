import { Injectable } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { AuthSettings } from '../auth/auth-settings';
import { canonicalJson } from '../modules/weekly-plans/business/services/planning-rules';
import type { ResearchContext } from './research-scope';
import { requireResearchScope } from './research-scope';

@Injectable()
export class ResearchPreviewService {
  constructor(private readonly settings: AuthSettings) {}
  proof(operation: string, context: ResearchContext, payload: unknown, revision: number): string {
    requireResearchScope(context);
    return createHmac('sha256', this.settings.value.rateKey)
      .update(
        canonicalJson([
          'research-preview:v1',
          operation,
          context.userId,
          context.workspaceId,
          context.identity.sessionId,
          revision,
          payload,
        ]),
      )
      .digest('hex');
  }
  verify(
    operation: string,
    context: ResearchContext,
    payload: unknown,
    revision: number,
    candidate: string,
  ): boolean {
    return (
      /^[a-f0-9]{64}$/.test(candidate) &&
      timingSafeEqual(
        Buffer.from(this.proof(operation, context, payload, revision), 'hex'),
        Buffer.from(candidate, 'hex'),
      )
    );
  }
}
