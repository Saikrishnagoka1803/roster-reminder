import { AccountEmail } from './email-sender';

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
}

const escapeHtml = (value: string): string =>
  value.replace(
    /[&<>"']/g,
    (character) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#039;',
      })[character] ?? character,
  );

const tokenUrl = (webAppUrl: string, path: string, token: string): string => {
  const url = new URL(path, webAppUrl);
  url.searchParams.set('token', token);
  return url.toString();
};

export const verificationEmail = (
  webAppUrl: string,
  account: AccountEmail,
  token: string,
  ttlHours: number,
): RenderedEmail => {
  const url = tokenUrl(webAppUrl, '/verify-email', token);
  const name = escapeHtml(account.displayName);

  return {
    subject: 'Verify your Roster Reminder account',
    text: `Hello ${account.displayName},\n\nVerify your account: ${url}\n\nThis link expires in ${ttlHours} hours.`,
    html: `<p>Hello ${name},</p><p><a href="${escapeHtml(url)}">Verify your account</a></p><p>This link expires in ${ttlHours} hours.</p>`,
  };
};

export const passwordResetEmail = (
  webAppUrl: string,
  account: AccountEmail,
  token: string,
  ttlMinutes: number,
): RenderedEmail => {
  const url = tokenUrl(webAppUrl, '/reset-password', token);
  const name = escapeHtml(account.displayName);

  return {
    subject: 'Reset your Roster Reminder password',
    text: `Hello ${account.displayName},\n\nReset your password: ${url}\n\nThis link expires in ${ttlMinutes} minutes.`,
    html: `<p>Hello ${name},</p><p><a href="${escapeHtml(url)}">Reset your password</a></p><p>This link expires in ${ttlMinutes} minutes.</p>`,
  };
};

export const passwordChangedEmail = (account: AccountEmail): RenderedEmail => ({
  subject: 'Your Roster Reminder password was changed',
  text: `Hello ${account.displayName},\n\nYour password was changed. If this was not you, contact your administrator immediately.`,
  html: `<p>Hello ${escapeHtml(account.displayName)},</p><p>Your password was changed. If this was not you, contact your administrator immediately.</p>`,
});
