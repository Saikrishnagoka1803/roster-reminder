import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';

export interface VerificationToken {
  rawToken: string;
  tokenHash: string;
}

@Injectable()
export class VerificationTokenFactory {
  create(): VerificationToken {
    const rawToken = randomBytes(32).toString('base64url');
    const tokenHash = this.hash(rawToken);

    return { rawToken, tokenHash };
  }

  hash(rawToken: string): string {
    return createHash('sha256').update(rawToken).digest('hex');
  }
}
