import { ConfigService } from '@nestjs/config';
import { verify } from 'argon2';
import { Argon2PasswordHasher } from './argon2-password-hasher';

describe('Argon2PasswordHasher', () => {
  it('creates a verifiable Argon2id hash without storing the password', async () => {
    const settings: Record<string, number> = {
      'auth.passwordHash.memoryCost': 8192,
      'auth.passwordHash.timeCost': 1,
      'auth.passwordHash.parallelism': 1,
    };
    const config = {
      getOrThrow: (key: string) => settings[key],
    } as ConfigService;
    const hasher = new Argon2PasswordHasher(config);
    const password = 'a sufficiently long password';

    const passwordHash = await hasher.hash(password);

    expect(passwordHash).toMatch(/^\$argon2id\$/);
    await expect(verify(passwordHash, password)).resolves.toBe(true);
    await expect(hasher.verify(passwordHash, password)).resolves.toBe(true);
    expect(passwordHash).not.toContain(password);
  });
});
