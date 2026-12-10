import { requireResearchTransaction } from '../../../../database/research-scope';
import {
  missingResearchScope,
  requireResearchScope,
  researchFilter,
  researchActivityFilter,
} from '../../../../database/research-scope';
import type { ResearchContext } from '../../../../database/research-scope';
import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { ClientSession, Connection } from 'mongoose';
import { randomUUID } from 'node:crypto';

@Injectable()
export class PlanningReferencesRepository {
  constructor(@InjectConnection() private readonly connection: Connection) {}
  async rewarded(
    ref: string,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    return !!(await this.connection
      .collection('xp_transactions')
      .findOne(researchActivityFilter(research, { sourceId: ref }), {
        session,
        projection: { _id: 1 },
      }));
  }
  async blockers(
    refs: string[],
    session: ClientSession,
    historyOnly = false,
    research: ResearchContext = missingResearchScope(),
  ): Promise<string[]> {
    requireResearchScope(research);

    const reasons: string[] = [];
    // Sequential operations share one MongoDB transaction/session.
    if (
      await this.connection
        .collection('focus_sessions')
        .findOne(researchActivityFilter(research, { taskRef: { $in: refs } }), {
          session,
          projection: { _id: 1 },
        })
    )
      reasons.push(
        'A task has an active or historical Focus session. Preserve its original week and timer history.',
      );
    if (
      await this.connection
        .collection('xp_transactions')
        .findOne(researchActivityFilter(research, { sourceId: { $in: refs } }), {
          session,
          projection: { _id: 1 },
        })
    )
      reasons.push('A task has XP ledger history. Its original weekly identity must be preserved.');
    if (
      await this.connection
        .collection('daily_activity')
        .findOne(researchActivityFilter(research, { 'events.sourceId': { $in: refs } }), {
          session,
          projection: { _id: 1 },
        })
    )
      reasons.push('A task has historical daily activity.');
    if (!historyOnly) {
      if (
        await this.connection
          .collection('goals')
          .findOne(researchFilter(research, { linkedTaskIds: { $in: refs } }), {
            session,
            projection: { _id: 1 },
          })
      )
        reasons.push('A Research Goal references this task. Remove the link explicitly first.');
      if (
        await this.connection.collection('research_skills').findOne(
          researchFilter(research, {
            associations: { $elemMatch: { sourceType: 'weekly_task', sourceId: { $in: refs } } },
          }),
          { session, projection: { _id: 1 } },
        )
      )
        reasons.push(
          'A Research Skill references this task. Remove the activity link explicitly first.',
        );
      if (
        await this.connection
          .collection('supervisor_meetings')
          .findOne(researchFilter(research, { 'actions.linkedTaskIds': { $in: refs } }), {
            session,
            projection: { _id: 1 },
          })
      )
        reasons.push('A meeting action references this task. Remove its link explicitly first.');
    }
    return reasons;
  }
  relatedWeek(
    weekId: string,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);

    return this.connection
      .collection('goals')
      .findOne(researchFilter(research, { relatedWeekId: weekId }), {
        session,
        projection: { _id: 1 },
      });
  }
  removeResourceLinks(refs: string[], session: ClientSession, research: ResearchContext) {
    requireResearchTransaction(session);
    return this.connection
      .collection('resource_links')
      .deleteMany(researchFilter(research, { targetType: 'task', targetRef: { $in: refs } }), {
        session,
      });
  }
  async migrate(
    oldRef: string,
    newRef: string,
    session: ClientSession,
    research: ResearchContext = missingResearchScope(),
  ) {
    requireResearchScope(research);
    requireResearchTransaction(session);

    await this.connection
      .collection('resource_links')
      .updateMany(
        researchFilter(research, { targetType: 'task', targetRef: oldRef }),
        { $set: { targetRef: newRef } },
        { session },
      );

    const now = new Date();
    await this.connection.collection('goals').updateMany(
      researchFilter(research, { linkedTaskIds: oldRef }),
      [
        {
          $set: {
            linkedTaskIds: {
              $map: {
                input: '$linkedTaskIds',
                as: 'ref',
                in: { $cond: [{ $eq: ['$$ref', oldRef] }, newRef, '$$ref'] },
              },
            },
            updatedAt: now,
          },
        },
      ],
      { session },
    );
    await this.connection.collection('research_skills').updateMany(
      researchFilter(research, {
        associations: { $elemMatch: { sourceType: 'weekly_task', sourceId: oldRef } },
      }),
      {
        $set: {
          'associations.$[link].sourceId': newRef,
          updatedAt: now,
          editVersion: randomUUID(),
        },
      },
      { session, arrayFilters: [{ 'link.sourceType': 'weekly_task', 'link.sourceId': oldRef }] },
    );
    await this.connection.collection('supervisor_meetings').updateMany(
      researchFilter(research, { 'actions.linkedTaskIds': oldRef }),
      [
        {
          $set: {
            actions: {
              $map: {
                input: '$actions',
                as: 'action',
                in: {
                  $mergeObjects: [
                    '$$action',
                    {
                      linkedTaskIds: {
                        $map: {
                          input: '$$action.linkedTaskIds',
                          as: 'ref',
                          in: { $cond: [{ $eq: ['$$ref', oldRef] }, newRef, '$$ref'] },
                        },
                      },
                    },
                  ],
                },
              },
            },
            updatedAt: now,
            editVersion: randomUUID(),
          },
        },
      ],
      { session },
    );
  }
}
