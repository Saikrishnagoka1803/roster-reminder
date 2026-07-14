import { environmentSchema } from './environment.schema';

describe('environmentSchema', () => {
  it('accepts a complete development configuration', () => {
    const result = environmentSchema.validate({
      NODE_ENV: 'development',
      DATABASE_URL: 'postgresql://user:password@localhost:5432/app',
      PORT: 3000,
    });

    expect(result.error).toBeUndefined();
    expect(result.value).toMatchObject({
      API_PREFIX: 'api/v1',
      ARGON2_MEMORY_KIB: 19456,
      EMAIL_VERIFICATION_TTL_HOURS: 24,
      LOG_LEVEL: 'info',
    });
  });

  it('rejects a missing database URL', () => {
    const result = environmentSchema.validate({
      NODE_ENV: 'development',
    });

    expect(result.error?.message).toContain('DATABASE_URL');
  });

  it('rejects an unsupported database scheme', () => {
    const result = environmentSchema.validate({
      DATABASE_URL: 'mysql://user:password@localhost:3306/app',
    });

    expect(result.error?.message).toContain('DATABASE_URL');
  });

  it('rejects unsafe Argon2 memory settings', () => {
    const result = environmentSchema.validate({
      DATABASE_URL: 'postgresql://user:password@localhost:5432/app',
      ARGON2_MEMORY_KIB: 1024,
    });

    expect(result.error?.message).toContain('ARGON2_MEMORY_KIB');
  });

  it('requires production authentication and provider secrets', () => {
    const result = environmentSchema.validate(
      {
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://user:password@database.example/app',
        EMAIL_DRIVER: 'resend',
        PASSWORD_COMPROMISE_DRIVER: 'hibp',
      },
      { abortEarly: false },
    );

    expect(result.error?.message).toContain('JWT_ACCESS_SECRET');
    expect(result.error?.message).toContain('RESEND_API_KEY');
  });
});
