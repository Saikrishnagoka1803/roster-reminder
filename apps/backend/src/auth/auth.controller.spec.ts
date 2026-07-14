import { Test, TestingModule } from '@nestjs/testing';
import { AuthController } from './auth.controller';
import { AuthService, REGISTRATION_RESPONSE } from './auth.service';

describe('AuthController', () => {
  let controller: AuthController;
  let authService: { register: jest.Mock };

  beforeEach(async () => {
    authService = {
      register: jest.fn().mockResolvedValue(REGISTRATION_RESPONSE),
    };
    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [{ provide: AuthService, useValue: authService }],
    }).compile();

    controller = module.get(AuthController);
  });

  it('delegates registration to the application service', async () => {
    const input = {
      email: 'employee@example.com',
      password: 'a sufficiently long password',
      displayName: 'Test Employee',
      defaultTimezone: 'Europe/Dublin',
    };

    await expect(controller.register(input)).resolves.toEqual(
      REGISTRATION_RESPONSE,
    );
    expect(authService.register).toHaveBeenCalledWith(input);
  });
});
