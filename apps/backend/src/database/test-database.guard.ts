const TEST_DATABASE_SUFFIX = '_test';

export function assertSafeTestDatabaseUrl(databaseUrl: string): void {
  let url: URL;

  try {
    url = new URL(databaseUrl);
  } catch {
    throw new Error('The test database URL is not a valid URL.');
  }

  if (!['postgres:', 'postgresql:'].includes(url.protocol)) {
    throw new Error('Tests require a PostgreSQL database URL.');
  }

  const databaseName = decodeURIComponent(url.pathname).replace(/^\//, '');

  if (!databaseName.endsWith(TEST_DATABASE_SUFFIX)) {
    throw new Error(
      `Refusing destructive test setup: database name must end with "${TEST_DATABASE_SUFFIX}".`,
    );
  }
}
