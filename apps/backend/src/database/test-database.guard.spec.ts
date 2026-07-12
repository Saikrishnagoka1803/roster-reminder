import { assertSafeTestDatabaseUrl } from './test-database.guard';

describe('assertSafeTestDatabaseUrl', () => {
  it('accepts an explicitly named PostgreSQL test database', () => {
    expect(() =>
      assertSafeTestDatabaseUrl(
        'postgresql://user:password@localhost:5433/roster_reminder_test',
      ),
    ).not.toThrow();
  });

  it('rejects a development database', () => {
    expect(() =>
      assertSafeTestDatabaseUrl(
        'postgresql://user:password@localhost:5433/roster_reminder',
      ),
    ).toThrow('must end with "_test"');
  });

  it('rejects a non-PostgreSQL URL', () => {
    expect(() =>
      assertSafeTestDatabaseUrl('mysql://user:password@localhost/app_test'),
    ).toThrow('PostgreSQL');
  });
});
