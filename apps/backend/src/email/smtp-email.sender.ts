import nodemailer, { Transporter } from 'nodemailer';
import {
  passwordChangedEmail,
  passwordResetEmail,
  verificationEmail,
} from './account-email-content';
import { AccountEmail, EmailSender } from './email-sender';

export interface SmtpEmailSenderOptions {
  host: string;
  port: number;
  from: string;
  webAppUrl: string;
  verificationTtlHours: number;
  passwordResetTtlMinutes: number;
}

export class SmtpEmailSender implements EmailSender {
  private readonly transport: Transporter;

  constructor(private readonly options: SmtpEmailSenderOptions) {
    this.transport = nodemailer.createTransport({
      host: options.host,
      port: options.port,
      secure: false,
    });
  }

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
    await this.transport.sendMail({
      from: this.options.from,
      to: account.email,
      subject: content.subject,
      text: content.text,
      html: content.html,
    });
  }
}
