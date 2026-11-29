import { Injectable } from '@nestjs/common';
import * as nodemailer from 'nodemailer';
import { isEmail } from 'class-validator';
import { AuthSettings } from '../../../../auth/auth-settings';
export interface AuthEmail {
  to: string;
  subject: string;
  text: string;
  html: string;
}
export interface EmailDelivery {
  send(message: AuthEmail): Promise<void>;
}
export const EMAIL_DELIVERY = Symbol('EMAIL_DELIVERY');
@Injectable()
export class InMemoryEmail implements EmailDelivery {
  readonly messages: AuthEmail[] = [];
  fail = false;
  send(message: AuthEmail): Promise<void> {
    if (this.fail) return Promise.reject(new Error('Email delivery unavailable'));
    this.messages.push(structuredClone(message));
    return Promise.resolve();
  }
}
export class MailpitEmail implements EmailDelivery {
  private readonly transport: ReturnType<typeof nodemailer.createTransport>;
  constructor(private readonly settings: AuthSettings) {
    this.transport = nodemailer.createTransport({
      host: settings.value.smtpHost,
      port: settings.value.smtpPort,
      secure: false,
      ignoreTLS: true,
      connectionTimeout: 5000,
      socketTimeout: 5000,
      logger: false,
      debug: false,
    });
  }
  async send(message: AuthEmail) {
    if (!/@[^@]+\.(?:test|invalid)$/i.test(message.to))
      throw new Error('Only synthetic local recipients are allowed');
    await this.transport.sendMail({
      from: this.settings.value.emailFrom,
      ...message,
      disableFileAccess: true,
      disableUrlAccess: true,
    });
  }
}
export class ResendEmail implements EmailDelivery {
  constructor(
    private readonly apiKey: string,
    private readonly from: string,
    private readonly sendRequest: typeof fetch = fetch,
  ) {}
  async send(message: AuthEmail) {
    if (!this.apiKey || /\r|\n/.test(this.from))
      throw new Error('Email provider configuration required');
    try {
      const response = await this.sendRequest('https://api.resend.com/emails', {
        method: 'POST',
        headers: { authorization: 'Bearer ' + this.apiKey, 'content-type': 'application/json' },
        body: JSON.stringify({
          from: this.from,
          to: [message.to],
          subject: message.subject,
          text: message.text,
          html: message.html,
        }),
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) throw new Error('Email provider unavailable');
      await response.body?.cancel();
    } catch {
      throw new Error('Email provider unavailable');
    }
  }
}
// Reserved for a later, explicitly enabled production composition. No dev fallback.
export function resendFromEnvironment(
  env: Record<string, unknown>,
  sendRequest: typeof fetch = fetch,
): EmailDelivery {
  const apiKey = env.AUTH_RESEND_API_KEY,
    from = env.AUTH_EMAIL_FROM;
  if (
    typeof apiKey !== 'string' ||
    apiKey.length < 16 ||
    apiKey.length > 512 ||
    /\s/.test(apiKey) ||
    typeof from !== 'string' ||
    /\r|\n/.test(from) ||
    !isEmail(from.match(/<([^>]+)>$/)?.[1] ?? from)
  )
    throw new Error('Resend credentials and sender configuration are required');
  return new ResendEmail(apiKey, from, sendRequest);
}
export function createEmailDelivery(settings: AuthSettings): EmailDelivery {
  if (settings.value.mode === 'auth-test' && settings.value.emailProvider === 'memory')
    return new InMemoryEmail();
  if (settings.value.mode === 'auth-dev' && settings.value.emailProvider === 'mailpit')
    return new MailpitEmail(settings);
  throw new Error('No safe email adapter configured; fallback refused.');
}
