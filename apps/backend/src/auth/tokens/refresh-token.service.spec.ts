import { RefreshTokenService } from './refresh-token.service';

describe('RefreshTokenService', () => {
  it('creates a selector-secret credential and parses it to a stable hash', () => {
    const service = new RefreshTokenService();
    const credential = service.create();

    expect(service.parse(credential.rawToken)).toEqual({
      selector: credential.selector,
      tokenHash: credential.tokenHash,
    });
    expect(credential.rawToken).not.toContain(credential.tokenHash);
  });

  it('rejects malformed credentials', () => {
    const service = new RefreshTokenService();

    expect(service.parse('not-a-refresh-token')).toBeNull();
    expect(service.parse('short.secret')).toBeNull();
  });
});
