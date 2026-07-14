import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';

export interface RefreshCredential {
  rawToken: string;
  selector: string;
  tokenHash: string;
}

@Injectable()
export class RefreshTokenService {
  create(): RefreshCredential {
    const selector = randomBytes(16).toString('base64url');
    const secret = randomBytes(32).toString('base64url');

    return {
      rawToken: `${selector}.${secret}`,
      selector,
      tokenHash: this.hashSecret(secret),
    };
  }

  parse(rawToken: string): Omit<RefreshCredential, 'rawToken'> | null {
    const parts = rawToken.split('.');
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      return null;
    }

    const [selector, secret] = parts;
    if (
      !/^[A-Za-z0-9_-]{20,64}$/.test(selector) ||
      !/^[A-Za-z0-9_-]{40,128}$/.test(secret)
    ) {
      return null;
    }

    return { selector, tokenHash: this.hashSecret(secret) };
  }

  private hashSecret(secret: string): string {
    return createHash('sha256').update(secret).digest('hex');
  }
}
