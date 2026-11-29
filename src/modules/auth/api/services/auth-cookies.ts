import { Injectable } from '@nestjs/common';
import { parseCookie, stringifySetCookie } from 'cookie';
import type { Request, Response } from 'express';
import { AuthSettings, DAY } from '../../../../auth/auth-settings';
import { validToken } from '../../business/services/auth-crypto';
@Injectable()
export class AuthCookies {
  constructor(private readonly settings: AuthSettings) {}
  name(kind: 'session' | 'browser' | 'flow') {
    return (this.settings.value.secureCookies ? '__Host-' : '') + 'phdq_auth_' + kind;
  }
  read(request: Request, kind: 'session' | 'browser' | 'flow') {
    const raw = parseCookie(request.headers.cookie ?? '')[this.name(kind)];
    return validToken(raw) ? raw : undefined;
  }
  set(response: Response, kind: 'session' | 'browser' | 'flow', value: string, expires: Date) {
    response.append(
      'Set-Cookie',
      stringifySetCookie({
        name: this.name(kind),
        value,
        path: '/',
        httpOnly: true,
        secure: this.settings.value.secureCookies,
        sameSite: 'lax',
        expires,
      }),
    );
  }
  clear(response: Response, kind: 'session' | 'flow') {
    this.set(response, kind, '', new Date(0));
  }
  browser(response: Response, value: string) {
    this.set(response, 'browser', value, new Date(Date.now() + 30 * DAY));
  }
}
