import {
  BadRequestException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PASSWORD_COMPROMISE_CHECKER } from './password-compromise-checker';
import type { PasswordCompromiseChecker } from './password-compromise-checker';

@Injectable()
export class PasswordPolicyService {
  constructor(
    @Inject(PASSWORD_COMPROMISE_CHECKER)
    private readonly compromiseChecker: PasswordCompromiseChecker,
  ) {}

  async assertAllowed(password: string): Promise<void> {
    let compromised: boolean;
    try {
      compromised = await this.compromiseChecker.isCompromised(password);
    } catch {
      throw new ServiceUnavailableException(
        'Password safety validation is temporarily unavailable.',
      );
    }

    if (compromised) {
      throw new BadRequestException(
        'Choose a password that has not appeared in common or breached-password lists.',
      );
    }
  }
}
