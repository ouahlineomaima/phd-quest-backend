import { ForbiddenException, Injectable } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthSettings } from '../../../../auth/auth-settings';
import { authenticationClientIp } from '../../../../auth/production-transport';
import { SessionService, invalidSession } from '../../business/services/session.service';
import { AuthTokens } from '../../business/services/token.service';
import { AuthRateLimit } from '../../business/services/rate-limit.service';
import { canonicalEmail } from '../../business/services/auth.service';
import { AuthCookies } from '../services/auth-cookies';
import { IDENTITY, POLICY } from '../decorators/auth-policy';
import type { AuthRequest, RoutePolicy } from '../decorators/auth-policy';
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly settings: AuthSettings,
    private readonly sessions: SessionService,
    private readonly tokens: AuthTokens,
    private readonly rates: AuthRateLimit,
    private readonly cookies: AuthCookies,
  ) {}
  async canActivate(context: ExecutionContext) {
    const policy = this.reflector.get<RoutePolicy | undefined>(POLICY, context.getHandler());
    if (!policy) throw new ForbiddenException('Authentication route policy is missing.');
    const request = context.switchToHttp().getRequest<AuthRequest>();
    const mutation = !['GET', 'HEAD', 'OPTIONS'].includes(request.method);
    if (
      mutation &&
      (request.headers['sec-fetch-site'] === 'cross-site' ||
        !this.settings.value.origins.includes(request.headers.origin ?? '') ||
        !/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] ?? '') ||
        request.headers['x-phdq-auth'] !== '1')
    )
      throw new ForbiddenException({
        code: 'UNTRUSTED_AUTH_REQUEST',
        message: 'Use a trusted origin, JSON and the authentication request header.',
      });
    let resolved: Awaited<ReturnType<SessionService['resolve']>> | undefined;
    if (policy.session !== 'none') {
      try {
        resolved = await this.sessions.resolve(this.cookies.read(request, 'session'));
      } catch (error) {
        if (policy.session === 'required') throw error;
      }
      if (resolved) {
        const tab = request.headers['x-phdq-presentation-tab'];
        if (
          typeof tab === 'string' &&
          /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(tab)
        )
          resolved.identity = { ...resolved.identity, presentationTab: tab };
        Object.defineProperty(request, IDENTITY, {
          value: resolved.identity,
          enumerable: false,
          writable: false,
        });
        if (policy.recent) this.sessions.recent(resolved.identity);
      }
    }
    const body: unknown = request.body;
    const email =
      typeof body === 'object' && body !== null && 'email' in body && typeof body.email === 'string'
        ? canonicalEmail(body.email)
        : undefined;
    await this.rates.check(
      policy.action === 'session' ? (mutation ? 'write' : 'read') : policy.action,
      authenticationClientIp(request, this.settings.value),
      resolved?.identity.userId ?? email,
    );
    if (policy.csrf === 'flow' || (policy.csrf === 'session' && !resolved)) {
      if (policy.session === 'required') invalidSession();
      await this.tokens.validateFlow(
        this.cookies.read(request, 'flow'),
        request.headers['x-csrf-token'],
        this.cookies.read(request, 'browser'),
      );
    } else if (policy.csrf === 'session' && resolved)
      this.sessions.csrf(resolved.row, request.headers['x-csrf-token']);
    return true;
  }
}
