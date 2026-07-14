import { AccountEmail, EmailSender } from './email-sender';

export class MemoryEmailSender implements EmailSender {
  sendVerification(account: AccountEmail, token: string): Promise<void> {
    void account;
    void token;
    return Promise.resolve();
  }

  sendPasswordReset(account: AccountEmail, token: string): Promise<void> {
    void account;
    void token;
    return Promise.resolve();
  }

  sendPasswordChanged(account: AccountEmail): Promise<void> {
    void account;
    return Promise.resolve();
  }
}
