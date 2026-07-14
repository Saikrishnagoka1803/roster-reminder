export const USERS_REPOSITORY = Symbol('USERS_REPOSITORY');

export interface CreateUnverifiedUserInput {
  email: string;
  passwordHash: string;
  displayName: string;
  defaultTimezone: string;
  verificationTokenHash: string;
  verificationExpiresAt: Date;
}

export type CreateUnverifiedUserResult = 'created' | 'email-exists';

export interface AuthenticationUser {
  id: string;
  email: string;
  passwordHash: string;
  displayName: string;
  defaultTimezone: string;
  emailVerifiedAt: Date | null;
  status: 'ACTIVE' | 'DISABLED';
}

export interface PublicUser {
  id: string;
  email: string;
  displayName: string;
  defaultTimezone: string;
  emailVerifiedAt: Date | null;
}

export interface AccountEmailTarget {
  email: string;
  displayName: string;
}

export interface SingleUseTokenInput {
  email: string;
  tokenHash: string;
  expiresAt: Date;
}

export interface UsersRepository {
  createUnverified(
    input: CreateUnverifiedUserInput,
  ): Promise<CreateUnverifiedUserResult>;
  findForAuthentication(email: string): Promise<AuthenticationUser | null>;
  findPublicById(id: string): Promise<PublicUser | null>;
  verifyEmailToken(tokenHash: string, now: Date): Promise<boolean>;
  replaceEmailVerificationToken(
    input: SingleUseTokenInput,
  ): Promise<AccountEmailTarget | null>;
  createPasswordResetToken(
    input: SingleUseTokenInput,
  ): Promise<AccountEmailTarget | null>;
  resetPassword(
    tokenHash: string,
    passwordHash: string,
    now: Date,
  ): Promise<AccountEmailTarget | null>;
}
