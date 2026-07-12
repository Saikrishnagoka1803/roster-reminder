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
});
