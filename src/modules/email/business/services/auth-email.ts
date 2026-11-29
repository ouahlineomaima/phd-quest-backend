import { Inject, Injectable } from '@nestjs/common';
import { AuthSettings } from '../../../../auth/auth-settings';
import { EMAIL_DELIVERY, EmailDelivery, AuthEmail } from './email-delivery';
import { AuthEvents } from '../../../auth/business/services/auth-events';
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
  const text = `PhD Quest — Research. Progress. Achieve.\n\nHello ${name},\n${purpose}: ${url}\nThis action expires in ${expiry}. It does not sign you in automatically.\nIf you did not request this, ignore this email. Never share this link.\nStage B local testing: use the documented confirmation API; frontend pages are deferred.`;
  const html = `<!doctype html><html><body style="background:#0b1020;color:#edf0ff;font-family:Arial,sans-serif;padding:32px"><main style="max-width:560px;margin:auto;border:1px solid #343052;border-radius:16px;padding:28px"><h1 style="color:#a78bfa">PhD Quest</h1><p>Research. Progress. Achieve.</p><h2>${purpose}</h2><p>Hello ${escapeHtml(name)},</p><p><a style="color:#c4b5fd" href="${escapeHtml(url)}">${purpose}</a></p><p>This link expires in ${expiry}. Confirmation is explicit and does not sign you in automatically.</p><p>If you did not request this, ignore this email. Never share this link.</p></main></body></html>`;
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
      await this.delivery.send(authEmail(this.settings.value.origin, email, name, token, kind));
      return true;
    } catch {
      this.events.record('delivery_failed');
      return false;
    }
  }
}
