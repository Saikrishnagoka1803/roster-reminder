import { createHash } from 'node:crypto';
import type { PasswordCompromiseChecker } from './password-compromise-checker';

export class HibpPasswordCompromiseChecker implements PasswordCompromiseChecker {
  async isCompromised(password: string): Promise<boolean> {
    const hash = createHash('sha1')
      .update(password, 'utf8')
      .digest('hex')
      .toUpperCase();
    const prefix = hash.slice(0, 5);
    const suffix = hash.slice(5);
    const response = await fetch(
      `https://api.pwnedpasswords.com/range/${prefix}`,
      {
        headers: {
          'Add-Padding': 'true',
          'User-Agent': 'roster-reminder-password-screening',
        },
        signal: AbortSignal.timeout(5_000),
      },
    );
    if (!response.ok) {
      throw new Error(`Pwned Passwords returned HTTP ${response.status}.`);
    }

    const matches = (await response.text()).split(/\r?\n/);
    return matches.some((line) => {
      const [candidateSuffix, count] = line.split(':');
      return (
        candidateSuffix === suffix && Number.parseInt(count ?? '0', 10) > 0
      );
    });
  }
}
