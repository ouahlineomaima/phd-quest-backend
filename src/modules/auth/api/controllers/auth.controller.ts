import { Body, Controller, Get, HttpCode, Param, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthClock } from '../../../../auth/auth-settings';
import { AuthSettings } from '../../../../auth/auth-settings';
import { authenticationClientIp } from '../../../../auth/production-transport';
import { TurnstileService } from '../../business/services/turnstile.service';
import { AuthService } from '../../business/services/auth.service';
import { GoogleService } from '../../business/services/google.service';
import { SessionService } from '../../business/services/session.service';
import { AuthTokens } from '../../business/services/token.service';
import { TokenPurpose } from '../../persistence/enums/auth.enums';
import { randomToken } from '../../business/services/auth-crypto';
import { AuthGuard } from '../guards/auth.guard';
import { AuthCookies } from '../services/auth-cookies';
import { AuthPolicy, CurrentIdentity } from '../decorators/auth-policy';
import type { AuthenticatedIdentity } from '../contracts/auth-context';
import {
  ChallengeEmailDto,
  GoogleStartDto,
  LoginDto,
  ReauthenticateDto,
  RegisterDto,
  ResetDto,
  VerifyDto,
  ProfileNameDto,
  WorkspaceNameDto,
} from '../dtos/auth.dto';

@Controller('auth')
@UseGuards(AuthGuard)
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
    private readonly google: GoogleService,
    private readonly tokens: AuthTokens,
    private readonly cookies: AuthCookies,
    private readonly clock: AuthClock,
    private readonly turnstile: TurnstileService,
    private readonly settings: AuthSettings,
  ) {}
  @Get('protection')
  @AuthPolicy({ session: 'none', csrf: 'none', action: 'flow' })
  protection() {
    return this.turnstile.configuration();
  }
  @Post('profile')
  @HttpCode(200)
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  updateProfile(@Body() input: ProfileNameDto, @CurrentIdentity() identity: AuthenticatedIdentity) {
    return this.auth.updateProfile(identity, input.displayName, input.expectedDisplayName);
  }
  @Post('workspace')
  @HttpCode(200)
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session' })
  updateWorkspace(
    @Body() input: WorkspaceNameDto,
    @CurrentIdentity() identity: AuthenticatedIdentity,
  ) {
    return this.auth.updateWorkspace(identity, input.name, input.expectedName);
  }
  private browser(request: Request) {
    return this.cookies.read(request, 'browser')!;
  }
  private signedIn(response: Response, result: Awaited<ReturnType<SessionService['issue']>>) {
    this.cookies.set(response, 'session', result.token, result.row.absoluteExpiresAt);
    this.cookies.clear(response, 'flow');
    return { user: result.user, csrfToken: result.row.csrfToken };
  }
  @Post('flow')
  @HttpCode(200)
  @AuthPolicy({ session: 'none', csrf: 'bootstrap', action: 'flow' })
  async flow(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    const browser = this.cookies.read(request, 'browser') ?? randomToken();
    this.cookies.browser(response, browser);
    const flow = await this.tokens.flow(browser);
    this.cookies.set(response, 'flow', flow.token, new Date(this.clock.now().getTime() + 600000));
    return { csrfToken: flow.csrf };
  }
  @Post('register')
  @HttpCode(202)
  @AuthPolicy({ session: 'none', csrf: 'flow', action: 'register' })
  async register(@Body() input: RegisterDto, @Req() request: Request) {
    await this.turnstile.verify(
      input.challengeToken,
      'register',
      authenticationClientIp(request, this.settings.value),
    );
    return this.auth.register(input, this.browser(request));
  }
  @Post('login')
  @HttpCode(200)
  @AuthPolicy({ session: 'none', csrf: 'flow', action: 'login' })
  async login(
    @Body() input: LoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.auth.login(input.email, input.password);
    await this.tokens.consumeFlow(this.cookies.read(request, 'flow'));
    return this.signedIn(response, result);
  }
  @Post('email/verify')
  @HttpCode(200)
  @AuthPolicy({ session: 'none', csrf: 'flow', action: 'verify' })
  verify(@Body() input: VerifyDto, @Req() request: Request) {
    return this.auth.verify(input.token, this.browser(request), input.password);
  }
  @Post('email/resend')
  @HttpCode(202)
  @AuthPolicy({ session: 'none', csrf: 'flow', action: 'resend' })
  async resend(@Body() input: ChallengeEmailDto, @Req() request: Request) {
    await this.turnstile.verify(
      input.challengeToken,
      'resend',
      authenticationClientIp(request, this.settings.value),
    );
    return this.auth.resend(input.email, this.browser(request), TokenPurpose.Verification);
  }
  @Post('password/forgot')
  @HttpCode(202)
  @AuthPolicy({ session: 'none', csrf: 'flow', action: 'forgot' })
  async forgot(@Body() input: ChallengeEmailDto, @Req() request: Request) {
    await this.turnstile.verify(
      input.challengeToken,
      'forgot',
      authenticationClientIp(request, this.settings.value),
    );
    return this.auth.resend(input.email, this.browser(request), TokenPurpose.Reset);
  }
  @Post('password/reset')
  @HttpCode(200)
  @AuthPolicy({ session: 'none', csrf: 'flow', action: 'reset' })
  reset(@Body() input: ResetDto) {
    return this.auth.reset(input.token, input.password, input.passwordConfirmation);
  }
  @Get('me')
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'identity' })
  me(@CurrentIdentity() identity: AuthenticatedIdentity) {
    return this.auth.me(identity);
  }
  @Get('csrf')
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'identity' })
  csrf(@CurrentIdentity() identity: AuthenticatedIdentity) {
    return this.sessions.csrfFor(identity);
  }
  @Get('sessions')
  @AuthPolicy({ session: 'required', csrf: 'none', action: 'identity' })
  list(@CurrentIdentity() identity: AuthenticatedIdentity) {
    return this.sessions.list(identity);
  }
  @Post('logout')
  @HttpCode(200)
  @AuthPolicy({ session: 'optional', csrf: 'session', action: 'session_management' })
  async logout(
    @CurrentIdentity() identity: AuthenticatedIdentity | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.sessions.logout(identity ?? null);
    this.cookies.clear(response, 'session');
    return result;
  }
  @Post('logout-all')
  @HttpCode(200)
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session_management', recent: true })
  async logoutAll(
    @CurrentIdentity() identity: AuthenticatedIdentity,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.sessions.logout(identity, true);
    this.cookies.clear(response, 'session');
    return result;
  }
  @Post('sessions/:sessionId/revoke')
  @HttpCode(200)
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'session_management', recent: true })
  async revoke(
    @Param('sessionId') id: string,
    @CurrentIdentity() identity: AuthenticatedIdentity,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.sessions.logout(identity, false, id);
    if (id === identity.sessionId) this.cookies.clear(response, 'session');
    return result;
  }
  @Post('reauthenticate')
  @HttpCode(200)
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'reauthenticate' })
  reauthenticate(
    @Body() input: ReauthenticateDto,
    @CurrentIdentity() identity: AuthenticatedIdentity,
  ) {
    return this.auth.reauthenticate(identity, input.password);
  }
  @Post('google/start')
  @HttpCode(200)
  @AuthPolicy({ session: 'none', csrf: 'flow', action: 'google' })
  async googleStart(@Body() input: GoogleStartDto, @Req() request: Request) {
    const verified = await this.turnstile.verify(
      input.challengeToken,
      'google',
      authenticationClientIp(request, this.settings.value),
    );
    return this.google.start(this.browser(request), input.returnPath, undefined, verified);
  }
  @Post('identities/google/link')
  @HttpCode(200)
  @AuthPolicy({ session: 'required', csrf: 'session', action: 'link', recent: true })
  googleLink(
    @Body() input: GoogleStartDto,
    @Req() request: Request,
    @CurrentIdentity() identity: AuthenticatedIdentity,
  ) {
    return this.google.start(this.browser(request), input.returnPath, identity);
  }
  @Get('google/callback')
  @AuthPolicy({ session: 'none', csrf: 'none', action: 'callback' })
  async callback(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    const query = new URL(request.originalUrl, 'http://localhost').searchParams;
    const result = await this.google.callback(
      query,
      this.browser(request) ?? '',
      this.cookies.read(request, 'session'),
    );
    if ('session' in result && result.session) {
      await this.tokens.consumeFlow(this.cookies.read(request, 'flow'));
      return this.signedIn(response, result.session);
    }
    return result;
  }
}
