import type { PasswordCompromiseChecker } from './password-compromise-checker';

const COMMON_PASSWORDS = new Set([
  '123456789012345',
  'letmeinletmein',
  'passwordpassword',
  'password123456',
  'qwertyuiopasdfg',
  'welcome123456789',
]);

export class LocalPasswordCompromiseChecker implements PasswordCompromiseChecker {
  isCompromised(password: string): Promise<boolean> {
    return Promise.resolve(COMMON_PASSWORDS.has(password.toLowerCase()));
  }
}
