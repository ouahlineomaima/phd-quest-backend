import { createParamDecorator, SetMetadata } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { RateAction } from '../../../../auth/auth-settings';
import type { AuthenticatedIdentity } from '../contracts/auth-context';
export const POLICY = 'phdq.auth.policy';
export const IDENTITY: unique symbol = Symbol('trusted identity');
export interface AuthRequest extends Request {
  readonly [IDENTITY]?: AuthenticatedIdentity;
}
export interface RoutePolicy {
  session: 'none' | 'required' | 'optional';
  csrf: 'flow' | 'session' | 'bootstrap' | 'none';
  action: RateAction;
  recent?: boolean;
}
export const AuthPolicy = (policy: RoutePolicy) => SetMetadata(POLICY, policy);
export const CurrentIdentity = createParamDecorator(
  (_data: unknown, context: ExecutionContext) =>
    context.switchToHttp().getRequest<AuthRequest>()[IDENTITY],
);
