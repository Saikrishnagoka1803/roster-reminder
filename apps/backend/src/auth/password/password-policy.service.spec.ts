import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PasswordPolicyService } from './password-policy.service';
import type { PasswordCompromiseChecker } from './password-compromise-checker';

describe('PasswordPolicyService', () => {
  it('rejects a password reported as compromised', async () => {
    const checker: PasswordCompromiseChecker = {
      isCompromised: jest.fn().mockResolvedValue(true),
    };
    const policy = new PasswordPolicyService(checker);

    await expect(
      policy.assertAllowed('passwordpassword'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('fails closed when production screening is unavailable', async () => {
    const checker: PasswordCompromiseChecker = {
      isCompromised: jest.fn().mockRejectedValue(new Error('unavailable')),
    };
    const policy = new PasswordPolicyService(checker);

    await expect(
      policy.assertAllowed('a unique long password'),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
