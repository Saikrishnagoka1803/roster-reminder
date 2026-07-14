import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { argon2id, hash, verify } from 'argon2';
import { PasswordHasher } from './password-hasher';

@Injectable()
export class Argon2PasswordHasher implements PasswordHasher {
  constructor(private readonly config: ConfigService) {}

  hash(password: string): Promise<string> {
    return hash(password, {
      type: argon2id,
      memoryCost: this.config.getOrThrow<number>(
        'auth.passwordHash.memoryCost',
      ),
      timeCost: this.config.getOrThrow<number>('auth.passwordHash.timeCost'),
      parallelism: this.config.getOrThrow<number>(
        'auth.passwordHash.parallelism',
      ),
    });
  }

  verify(passwordHash: string, password: string): Promise<boolean> {
    return verify(passwordHash, password);
  }
}
