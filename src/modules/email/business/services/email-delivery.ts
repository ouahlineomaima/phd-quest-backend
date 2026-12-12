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
  send(
    message: AuthEmail,
    options?: { idempotencyKey: string; priority?: 'auth' | 'normal' },
  ): Promise<void | { providerId?: string }>;
}
export class EmailDeliveryError extends Error {
  constructor(
    readonly status: number,
    readonly retryable: boolean,
    readonly retryAfterSeconds = 60,
    readonly quota?: 'day' | 'month',
  ) {
    super('Email provider unavailable');
  }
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
    private readonly testRecipient?: string,
  ) {}
  async send(message: AuthEmail, options?: { idempotencyKey: string }) {
    if (!this.apiKey || /\r|\n/.test(this.from))
      throw new Error('Email provider configuration required');
    if (this.testRecipient && message.to.toLowerCase() !== this.testRecipient)
      throw new Error('Email recipient is not enabled for development delivery');
    try {
      const response = await this.sendRequest('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          authorization: 'Bearer ' + this.apiKey,
          'content-type': 'application/json',
          ...(options ? { 'Idempotency-Key': options.idempotencyKey } : {}),
        },
        body: JSON.stringify({
          from: this.from,
          to: [message.to],
          subject: message.subject,
          text: message.text,
          html: message.html,
        }),
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) {
        const data: unknown = await response.json().catch(() => null);
        const name = data && typeof data === 'object' && 'name' in data ? data.name : '';
        const raw = response.headers?.get('retry-after');
        const seconds = raw && /^\d+$/.test(raw) ? Math.min(86400, Math.max(1, Number(raw))) : 60;
        throw new EmailDeliveryError(
          response.status,
          response.status === 429 || response.status >= 500,
          seconds,
          name === 'daily_quota_exceeded'
            ? 'day'
            : name === 'monthly_quota_exceeded'
              ? 'month'
              : undefined,
        );
      }
      if (options && typeof response.json === 'function') {
        const result: unknown = await response.json();
        return {
          providerId:
            result && typeof result === 'object' && 'id' in result && typeof result.id === 'string'
              ? result.id.slice(0, 200)
              : undefined,
        };
      }
      await response.body?.cancel();
    } catch (error) {
      if (error instanceof EmailDeliveryError) throw error;
      throw new EmailDeliveryError(0, true);
    }
  }
}
// Explicit configuration only. The development runtime always supplies a recipient restriction.
export function resendFromEnvironment(
  env: Record<string, unknown>,
  sendRequest: typeof fetch = fetch,
): EmailDelivery {
  const apiKey = env.AUTH_RESEND_API_KEY,
    from = env.AUTH_EMAIL_FROM,
    testRecipient = env.AUTH_RESEND_TEST_RECIPIENT;
  if (
    typeof apiKey !== 'string' ||
    apiKey.length < 16 ||
    apiKey.length > 512 ||
    /\s/.test(apiKey) ||
    typeof from !== 'string' ||
    /\r|\n/.test(from) ||
    !isEmail(from.match(/<([^>]+)>$/)?.[1] ?? from) ||
    (testRecipient !== undefined &&
      (typeof testRecipient !== 'string' ||
        testRecipient.length > 254 ||
        /\s/.test(testRecipient) ||
        !isEmail(testRecipient)))
  )
    throw new Error('Resend credentials and sender configuration are required');
  return new ResendEmail(
    apiKey,
    from,
    sendRequest,
    typeof testRecipient === 'string' ? testRecipient.toLowerCase() : undefined,
  );
}
export function createEmailDelivery(
  settings: AuthSettings,
  sendRequest: typeof fetch = fetch,
): EmailDelivery {
  if (
    settings.value.emailProvider === 'memory' &&
    (settings.value.mode === 'auth-test' ||
      (settings.value.mode === 'auth-dev' && settings.value.database === 'phd_quest_ux_demo'))
  )
    return new InMemoryEmail();
  if (settings.value.mode === 'auth-dev' && settings.value.emailProvider === 'mailpit')
    return new MailpitEmail(settings);
  if (settings.value.mode === 'auth-dev' && settings.value.emailProvider === 'resend') {
    if (!settings.value.resend?.testRecipient)
      throw new Error('Development email recipient required');
    return resendFromEnvironment(
      {
        AUTH_RESEND_API_KEY: settings.value.resend.apiKey,
        AUTH_EMAIL_FROM: settings.value.emailFrom,
        AUTH_RESEND_TEST_RECIPIENT: settings.value.resend.testRecipient,
      },
      sendRequest,
    );
  }
  if (
    settings.value.mode === 'auth-production' &&
    settings.value.emailProvider === 'resend' &&
    settings.value.resend
  )
    return resendFromEnvironment(
      {
        AUTH_RESEND_API_KEY: settings.value.resend.apiKey,
        AUTH_EMAIL_FROM: settings.value.emailFrom,
        ...(settings.value.resend.testRecipient
          ? { AUTH_RESEND_TEST_RECIPIENT: settings.value.resend.testRecipient }
          : {}),
      },
      sendRequest,
    );
  throw new Error('No safe email adapter configured; fallback refused.');
}
