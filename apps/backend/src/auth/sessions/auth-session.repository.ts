export const AUTH_SESSION_REPOSITORY = Symbol('AUTH_SESSION_REPOSITORY');

export interface ClientContext {
  userAgent?: string;
  ipAddress?: string;
}

export interface CreateSessionInput extends ClientContext {
  userId: string;
  familyId: string;
  refreshSelector: string;
  refreshTokenHash: string;
  expiresAt: Date;
  absoluteExpiresAt: Date;
}

export interface CreatedSession {
  id: string;
  userId: string;
  familyId: string;
  absoluteExpiresAt: Date;
}

export interface RotateSessionInput extends ClientContext {
  selector: string;
  tokenHash: string;
  replacementSelector: string;
  replacementTokenHash: string;
  replacementExpiresAt: Date;
  now: Date;
}

export type RotateSessionResult =
  | { outcome: 'rotated'; session: CreatedSession }
  | { outcome: 'invalid' }
  | { outcome: 'replayed' };

export interface RevokeSessionInput {
  userId: string;
  selector: string;
  tokenHash: string;
  now: Date;
}

export interface AuthSessionRepository {
  create(input: CreateSessionInput): Promise<CreatedSession>;
  rotate(input: RotateSessionInput): Promise<RotateSessionResult>;
  revoke(input: RevokeSessionInput): Promise<boolean>;
  revokeAll(userId: string, now: Date, reason: string): Promise<number>;
}
