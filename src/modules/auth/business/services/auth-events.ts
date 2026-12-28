import { Injectable, Logger } from '@nestjs/common';
import { Subject } from 'rxjs';
export type AuthEvent =
  | 'login_success'
  | 'login_failed'
  | 'session_revoked'
  | 'password_reset'
  | 'email_verified'
  | 'identity_linked'
  | 'rate_limited'
  | 'provider_failed'
  | 'delivery_failed';
@Injectable()
export class AuthEvents {
  private readonly changes = new Subject<{ event: AuthEvent; userId?: string }>();
  readonly changes$ = this.changes.asObservable();
  private readonly logger = new Logger('Authentication');
  record(event: AuthEvent, userId?: string) {
    this.logger.log(JSON.stringify({ event, ...(userId ? { userId } : {}) }));
    this.changes.next({ event, userId });
  }
}
