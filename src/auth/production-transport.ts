import { createHash, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import type { Request, Response, NextFunction } from 'express';
import type { AuthOptions } from './auth-settings';

export function productionTransport(settings: AuthOptions) {
  return (request: Request, response: Response, next: NextFunction) => {
    if (settings.mode !== 'auth-production') return next();
    response.setHeader('Strict-Transport-Security', 'max-age=31536000');
    if (['GET', 'HEAD'].includes(request.method) && request.path === '/api/health') return next();
    const secret = request.headers['x-phdq-proxy-secret'];
    const trusted =
      typeof secret === 'string' &&
      !!settings.production &&
      timingSafeEqual(
        createHash('sha256').update(secret).digest(),
        createHash('sha256').update(settings.production.proxySecret).digest(),
      );
    if (
      !trusted ||
      request.headers['x-phdq-forwarded-proto'] !== 'https' ||
      request.headers['x-phdq-forwarded-host'] !== new URL(settings.origin).host ||
      typeof request.headers['x-phdq-client-ip'] !== 'string' ||
      !isIP(request.headers['x-phdq-client-ip'])
    ) {
      response.status(403).json({
        statusCode: 403,
        code: 'UNTRUSTED_PROXY',
        message: 'Use the application API origin.',
      });
      return;
    }
    next();
  };
}

export function authenticationClientIp(request: Request, settings: AuthOptions) {
  // Express proxy trust stays disabled. Only the authenticated edge envelope
  // supplies a client IP in production; local/test behavior remains unchanged.
  return settings.mode === 'auth-production'
    ? String(request.headers['x-phdq-client-ip'] ?? 'unknown')
    : (request.socket.remoteAddress ?? 'unknown');
}
