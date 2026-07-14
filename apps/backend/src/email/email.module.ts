import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EMAIL_SENDER, EmailSender } from './email-sender';
import { MemoryEmailSender } from './memory-email.sender';
import { ResendEmailSender } from './resend-email.sender';
import { SmtpEmailSender } from './smtp-email.sender';

@Module({
  providers: [
    {
      provide: EMAIL_SENDER,
      inject: [ConfigService],
      useFactory: (config: ConfigService): EmailSender => {
        const driver = config.getOrThrow<string>('email.driver');
        const from = config.getOrThrow<string>('email.from');
        const webAppUrl = config.getOrThrow<string>('email.webAppUrl');
        const verificationTtlHours = config.getOrThrow<number>(
          'auth.emailVerificationTtlHours',
        );
        const passwordResetTtlMinutes = config.getOrThrow<number>(
          'auth.passwordResetTtlMinutes',
        );

        if (driver === 'memory') {
          return new MemoryEmailSender();
        }

        if (driver === 'resend') {
          return new ResendEmailSender({
            apiKey: config.getOrThrow<string>('email.resendApiKey'),
            from,
            webAppUrl,
            verificationTtlHours,
            passwordResetTtlMinutes,
          });
        }

        return new SmtpEmailSender({
          host: config.getOrThrow<string>('email.smtp.host'),
          port: config.getOrThrow<number>('email.smtp.port'),
          from,
          webAppUrl,
          verificationTtlHours,
          passwordResetTtlMinutes,
        });
      },
    },
  ],
  exports: [EMAIL_SENDER],
})
export class EmailModule {}
