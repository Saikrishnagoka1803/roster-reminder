process.env.NODE_ENV = 'test';
process.env.DATABASE_URL ??=
  'postgresql://roster_app:roster_local_password@localhost:5433/roster_reminder_test?schema=public';
process.env.LOG_LEVEL = 'silent';
process.env.API_PREFIX = 'api/v1';
process.env.CORS_ORIGINS = 'http://localhost:3001';
