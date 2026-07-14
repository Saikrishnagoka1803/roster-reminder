import {
  passwordChangedEmail,
  passwordResetEmail,
  verificationEmail,
} from './account-email-content';
import { AccountEmail, EmailSender } from './email-sender';

export interface ResendEmailSenderOptions {
  apiKey: string;
  from: string;
  webAppUrl: string;
  verificationTtlHours: number;
  passwordResetTtlMinutes: number;
}

export class ResendEmailSender implements EmailSender {
  constructor(private readonly options: ResendEmailSenderOptions) {}

  async sendVerification(account: AccountEmail, token: string): Promise<void> {
    await this.send(
      account,
      verificationEmail(
        this.options.webAppUrl,
        account,
        token,
        this.options.verificationTtlHours,
      ),
    );
  }

  async sendPasswordReset(account: AccountEmail, token: string): Promise<void> {
    await this.send(
      account,
      passwordResetEmail(
        this.options.webAppUrl,
        account,
        token,
        this.options.passwordResetTtlMinutes,
      ),
    );
  }

  async sendPasswordChanged(account: AccountEmail): Promise<void> {
    await this.send(account, passwordChangedEmail(account));
  }

  private async send(
    account: AccountEmail,
    content: { subject: string; text: string; html: string },
  ): Promise<void> {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.options.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: this.options.from,
        to: [account.email],
        subject: content.subject,
        text: content.text,
        html: content.html,
      }),
    });

    if (!response.ok) {
      throw new Error(
        `Resend rejected an account email with HTTP ${response.status}.`,
      );
    }
  }
}
