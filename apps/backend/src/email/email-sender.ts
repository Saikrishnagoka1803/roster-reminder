export const EMAIL_SENDER = Symbol('EMAIL_SENDER');

export interface AccountEmail {
  email: string;
  displayName: string;
}

export interface EmailSender {
  sendVerification(account: AccountEmail, token: string): Promise<void>;
  sendPasswordReset(account: AccountEmail, token: string): Promise<void>;
  sendPasswordChanged(account: AccountEmail): Promise<void>;
}
