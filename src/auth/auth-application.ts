import {
  BadRequestException,
  Controller,
  Get,
  Global,
  Module,
  PayloadTooLargeException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { DynamicModule } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { InjectConnection, MongooseModule } from '@nestjs/mongoose';
import type { Connection } from 'mongoose';
import { STATES } from 'mongoose';
import { productionTransport } from './production-transport';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { json } from 'express';
import type { Request, Response, NextFunction } from 'express';
import { AuthClock, AuthSettings, validateAuthEnvironment } from './auth-settings';
import type { AuthOptions } from './auth-settings';
import { UsersModule } from '../modules/users/users.module';
import { WorkspacesModule } from '../modules/workspaces/workspaces.module';
import {
  IDENTITY_MODEL,
  SESSION_MODEL,
  TOKEN_MODEL,
  RATE_MODEL,
  identitySchema,
  sessionSchema,
  tokenSchema,
  rateSchema,
} from '../modules/auth/persistence/models/auth.model';
import { AuthRepository } from '../modules/auth/persistence/repositories/auth.repository';
import { AuthService } from '../modules/auth/business/services/auth.service';
import { SessionService } from '../modules/auth/business/services/session.service';
import { AuthTokens } from '../modules/auth/business/services/token.service';
import { GoogleService } from '../modules/auth/business/services/google.service';
import { PasswordService } from '../modules/auth/business/services/password.service';
import { AuthCrypto } from '../modules/auth/business/services/auth-crypto';
import { AuthRateLimit } from '../modules/auth/business/services/rate-limit.service';
import { AuthEvents } from '../modules/auth/business/services/auth-events';
import { AuthController } from '../modules/auth/api/controllers/auth.controller';
import { AuthCookies } from '../modules/auth/api/services/auth-cookies';
import { AuthGuard } from '../modules/auth/api/guards/auth.guard';
import {
  EMAIL_DELIVERY,
  createEmailDelivery,
} from '../modules/email/business/services/email-delivery';
import { AuthEmailService } from '../modules/email/business/services/auth-email';
import { ApiExceptionFilter } from '../common/api-exception.filter';
import { createValidationPipe } from '../common/validation';
import { AuthenticatedResearchModule } from './research-application.module';
import { ResponseContextInterceptor } from '../modules/auth/api/interceptors/response-context.interceptor';
import { AbuseRepository } from '../modules/auth/persistence/repositories/abuse.repository';
import { AbuseProtection } from '../modules/auth/business/services/abuse-protection.service';
import {
  TurnstileService,
  SITEVERIFY_FETCH,
} from '../modules/auth/business/services/turnstile.service';
import { PendingAccountCleanup } from '../modules/auth/business/services/pending-account-cleanup.service';
import {
  EmailBudgetService,
  BudgetedEmail,
} from '../modules/email/business/services/email-budget.service';

@Global()
@Module({})
class AuthConfigurationModule {
  static configure(options: AuthOptions, clock: AuthClock): DynamicModule {
    return {
      module: AuthConfigurationModule,
      providers: [
        { provide: AuthSettings, useValue: new AuthSettings(options) },
        { provide: AuthClock, useValue: clock },
      ],
      exports: [AuthSettings, AuthClock],
    };
  }
}
@Controller('health')
class AuthHealthController {
  constructor(@InjectConnection() private readonly connection: Connection) {}
  @Get() health() {
    if (this.connection.readyState !== STATES.connected)
      throw new ServiceUnavailableException('Database unavailable');
    return { status: 'ok', application: 'phd-quest-auth' };
  }
}
@Module({})
export class AuthApplicationModule {
  static configure(
    options: AuthOptions,
    clock = new AuthClock(),
    testImports: DynamicModule[] = [],
  ): DynamicModule {
    return {
      module: AuthApplicationModule,
      // Make the existing guard dependencies injectable in the feature module.
      // This registers no APP_GUARD and changes no legacy route protection.
      global: true,
      exports: [
        AuthGuard,
        SessionService,
        AuthTokens,
        AuthRateLimit,
        AuthCookies,
        AuthEvents,
        EMAIL_DELIVERY,
        PendingAccountCleanup,
        AbuseProtection,
      ],
      imports: [
        AuthConfigurationModule.configure(options, clock),
        MongooseModule.forRoot(options.uri, {
          autoCreate: false,
          autoIndex: false,
          bufferCommands: false,
          maxPoolSize: 5,
          serverSelectionTimeoutMS: 5000,
        }),
        UsersModule,
        WorkspacesModule,
        AuthenticatedResearchModule,
        ...testImports,
        MongooseModule.forFeature([
          { name: IDENTITY_MODEL, schema: identitySchema },
          { name: SESSION_MODEL, schema: sessionSchema },
          { name: TOKEN_MODEL, schema: tokenSchema },
          { name: RATE_MODEL, schema: rateSchema },
        ]),
      ],
      controllers: [AuthController, AuthHealthController],
      providers: [
        AbuseRepository,
        AbuseProtection,
        TurnstileService,
        PendingAccountCleanup,
        EmailBudgetService,
        { provide: SITEVERIFY_FETCH, useValue: fetch },
        AuthRepository,
        AuthService,
        SessionService,
        AuthTokens,
        GoogleService,
        PasswordService,
        AuthCrypto,
        AuthRateLimit,
        AuthEvents,
        AuthCookies,
        AuthGuard,
        AuthEmailService,
        {
          provide: EMAIL_DELIVERY,
          useFactory: (settings: AuthSettings, budget: EmailBudgetService) => {
            const delivery = createEmailDelivery(settings);
            return settings.value.security.mode === 'enforce'
              ? new BudgetedEmail(delivery, budget)
              : delivery;
          },
          inject: [AuthSettings, EmailBudgetService],
        },
      ],
    };
  }
}
export async function createAuthApplication(
  env: Record<string, unknown>,
  clock = new AuthClock(),
  logger: false | undefined = undefined,
  testImports: DynamicModule[] = [],
) {
  const options = validateAuthEnvironment(env);
  if (testImports.length && options.mode !== 'auth-test')
    throw new Error('Research test composition is forbidden outside auth-test mode.');
  const app = await NestFactory.create<NestExpressApplication>(
    AuthApplicationModule.configure(options, clock, testImports),
    { bodyParser: false, logger, abortOnError: false },
  );
  app.getHttpAdapter().getInstance().set('trust proxy', false);
  app.useGlobalInterceptors(new ResponseContextInterceptor());
  app.use((_request: Request, response: Response, next: NextFunction) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });
  app.use(productionTransport(options));
  const authJson = json({ limit: 8192, strict: true });
  const researchJson = json({ limit: 20 * 1024 * 1024 + 65536, strict: true });
  app.use((request: Request, response: Response, next: NextFunction) =>
    request.path === '/api/auth' || request.path.startsWith('/api/auth/')
      ? authJson(request, response, next)
      : researchJson(request, response, next),
  );
  app.use((error: unknown, _request: Request, _response: Response, next: NextFunction) => {
    if (error && typeof error === 'object' && 'type' in error) {
      if (error.type === 'entity.too.large')
        return next(new PayloadTooLargeException('Request payload is too large.'));
      if (error.type === 'entity.parse.failed')
        return next(new BadRequestException('Malformed JSON request.'));
    }
    next(error);
  });
  app.setGlobalPrefix('api');
  app.useGlobalPipes(createValidationPipe());
  app.useGlobalFilters(new ApiExceptionFilter());
  app.enableCors({
    origin: options.origins.slice(),
    credentials: true,
    allowedHeaders: ['Content-Type', 'X-PhDQ-Auth', 'X-CSRF-Token', 'If-Match', 'Last-Event-ID'],
    methods: ['GET', 'POST', 'OPTIONS', 'PATCH', 'DELETE'],
  });
  return app;
}
