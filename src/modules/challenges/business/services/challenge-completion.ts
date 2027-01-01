import type { Connection, ClientSession } from 'mongoose';
import type { ResearchContext } from '../../../../database/research-scope';
import type { PersonalChallenge } from '../../persistence/interfaces/challenge.interface';
import { insertResearchNotice } from '../../../notifications/business/services/research-notifications';
export async function publishChallengeCompletion(
  connection: Connection,
  session: ClientSession,
  context: ResearchContext,
  row: PersonalChallenge,
  at: Date,
) {
  if (row.restored || row.status !== 'completed') return;
  await insertResearchNotice(
    connection,
    session,
    context,
    {
      key: 'challenge-completed:' + row._id,
      category: 'milestones',
      title: row.title,
      description:
        row.completionEvidence?.distribution === 'issued' && row.prospectiveFreezes
          ? `You earned ${row.prospectiveFreezes} Streak ${row.prospectiveFreezes === 1 ? 'Freeze' : 'Freezes'}.`
          : 'You completed your personal challenge.',
      route: '/app/challenges',
    },
    at,
  );
}
