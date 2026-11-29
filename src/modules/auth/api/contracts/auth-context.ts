import type { PublicUser } from '../../../users/persistence/interfaces/user.interface';
export interface AuthenticatedIdentity {
  readonly userId: string;
  readonly sessionId: string;
  readonly credentialVersion: number;
  readonly authenticatedAt: Date;
  readonly reauthenticatedAt: Date;
  readonly user: Readonly<PublicUser>;
}
