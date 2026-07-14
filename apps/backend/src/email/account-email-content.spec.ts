import { verificationEmail } from './account-email-content';

describe('account email content', () => {
  it('encodes raw tokens in links and escapes user-controlled HTML', () => {
    const content = verificationEmail(
      'https://app.example.com',
      {
        email: 'employee@example.com',
        displayName: '<script>alert(1)</script>',
      },
      'token with unsafe characters?',
      24,
    );

    expect(content.html).not.toContain('<script>');
    expect(content.html).toContain('&lt;script&gt;');
    expect(content.text).toContain('token+with+unsafe+characters%3F');
  });
});
