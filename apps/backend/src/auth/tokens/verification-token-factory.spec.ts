import { createHash } from 'node:crypto';
import { VerificationTokenFactory } from './verification-token-factory';

describe('VerificationTokenFactory', () => {
  it('creates a random opaque token and stores its SHA-256 hash representation', () => {
    const factory = new VerificationTokenFactory();
    const first = factory.create();
    const second = factory.create();

    expect(first.rawToken).not.toEqual(second.rawToken);
    expect(first.tokenHash).toEqual(
      createHash('sha256').update(first.rawToken).digest('hex'),
    );
    expect(first.tokenHash).not.toContain(first.rawToken);
  });
});
