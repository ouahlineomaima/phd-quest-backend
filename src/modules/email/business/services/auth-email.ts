import { Inject, Injectable } from '@nestjs/common';
import { AuthSettings } from '../../../../auth/auth-settings';
import { EMAIL_DELIVERY, EmailDelivery, AuthEmail } from './email-delivery';
import { AuthEvents } from '../../../auth/business/services/auth-events';
import { brandedEmail } from './branded-email';
import { digest } from '../../../auth/business/services/auth-crypto';
export function escapeHtml(value: string) {
  return value.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
}
export function authEmail(
  origin: string,
  to: string,
  name: string,
  token: string,
  kind: 'verification' | 'reset',
): AuthEmail {
  const verification = kind === 'verification',
    purpose = verification ? 'Verify your email' : 'Reset your password',
    expiry = verification ? '24 hours' : '30 minutes';
  const url =
    origin +
    (verification ? '/auth/verify-email' : '/auth/reset-password') +
    '#token=' +
    encodeURIComponent(token);
  const text = `PhD Quest — Research. Progress. Achieve.\n\nHello ${name},\n${purpose}: ${url}\nThis action expires in ${expiry}. It does not sign you in automatically.\nIf you did not request this, ignore this email. Never share this link.\nOpen the link in the browser that requested it and confirm the action.`;
  const html = brandedEmail(
    purpose,
    `<p>Hello ${escapeHtml(name)},</p><p>This link expires in ${expiry}. Confirmation is explicit and does not sign you in automatically.</p>`,
    url,
    purpose,
    'If you did not request this, ignore this email. Never share this link.',
  );
  return { to, subject: 'PhD Quest — ' + purpose, text, html };
}
@Injectable()
export class AuthEmailService {
  constructor(
    @Inject(EMAIL_DELIVERY) private readonly delivery: EmailDelivery,
    private readonly settings: AuthSettings,
    private readonly events: AuthEvents,
  ) {}
  async send(email: string, name: string, token: string, kind: 'verification' | 'reset') {
    try {
      await this.delivery.send(authEmail(this.settings.value.origin, email, name, token, kind), {
        idempotencyKey: 'phdq-auth-' + digest(token),
        priority: 'auth',
      });
      return true;
    } catch {
      this.events.record('delivery_failed');
      return false;
    }
  }
}
