import type {
  Competition,
  SocialNotification,
} from '../../../social/persistence/interfaces/social.interface';
import type { AuthEmail } from './email-delivery';
import { escapeHtml } from './auth-email';
import { brandedEmail } from './branded-email';
const labels = {
  xp: 'XP',
  tasks: 'completed tasks',
  focus: 'measured focus seconds',
  streak: 'consecutive days',
  goals: 'validated goals',
};
export function socialObjective(c: Pick<Competition, 'type' | 'target' | 'metric'>) {
  return c.type === 'race'
    ? `First to ${c.target} ${labels[c.metric]}`
    : `Highest ${labels[c.metric]} at the deadline`;
}
export function socialEmail(
  origin: string,
  to: string,
  notice: SocialNotification,
  sender: string,
  competition: Competition | null,
): AuthEmail {
  const friend = notice.type === 'friend-request';
  const route = friend
    ? '/app/friends'
    : '/app/competitions?competition=' + encodeURIComponent(notice.reference);
  const url = origin + route,
    action = friend ? 'Review friend request' : 'Review competition';
  const lines = friend
    ? [`${sender} sent you a friend request.`]
    : [
        `${sender} invited you to ${competition?.title ?? 'a competition'}.`,
        ...(competition
          ? [
              competition.type === 'race' ? 'Target race' : 'Score challenge',
              socialObjective(competition),
              `${competition.startDate} – ${competition.endDate} (${competition.timezone})`,
            ]
          : []),
      ];
  const footer =
    'Sign in to review. Acceptance is explicit inside the authenticated application. This email does not accept an invitation.';
  return {
    to,
    subject: 'PhD Quest — ' + action,
    text: ['PhD Quest — Research. Progress. Achieve.', ...lines, action + ': ' + url, footer].join(
      '\n\n',
    ),
    html: brandedEmail(
      action,
      lines.map((line) => '<p style="line-height:1.6">' + escapeHtml(line) + '</p>').join(''),
      url,
      action,
      footer,
    ),
  };
}
