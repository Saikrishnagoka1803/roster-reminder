const parseOrigins = (value: string | undefined): string[] =>
  (value ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

const parseDurationSeconds = (value: string): number => {
  const match = /^(\d+)(s|m|h)$/.exec(value);
  if (!match) {
    throw new Error('JWT_ACCESS_TTL must be a duration such as 15m.');
  }

  const amount = Number.parseInt(match[1], 10);
  const multiplier = match[2] === 'h' ? 3600 : match[2] === 'm' ? 60 : 1;
  return amount * multiplier;
};

export const configuration = () => ({
  app: {
    environment: process.env.NODE_ENV ?? 'development',
    port: Number.parseInt(process.env.PORT ?? '3000', 10),
    apiPrefix: process.env.API_PREFIX ?? 'api/v1',
    corsOrigins: parseOrigins(process.env.CORS_ORIGINS),
    bodyLimit: process.env.BODY_LIMIT ?? '100kb',
  },
  database: {
    url: process.env.DATABASE_URL,
  },
  logging: {
    level: process.env.LOG_LEVEL ?? 'info',
  },
  auth: {
    jwt: {
      secret:
        process.env.JWT_ACCESS_SECRET ??
        'development-only-jwt-secret-change-me',
      issuer: process.env.JWT_ISSUER ?? 'roster-reminder-api',
      audience: process.env.JWT_AUDIENCE ?? 'roster-reminder-clients',
      accessTtlSeconds: parseDurationSeconds(
        process.env.JWT_ACCESS_TTL ?? '15m',
      ),
    },
    refresh: {
      inactivityDays: Number.parseInt(
        process.env.REFRESH_INACTIVITY_DAYS ?? '30',
        10,
      ),
      absoluteDays: Number.parseInt(
        process.env.REFRESH_ABSOLUTE_DAYS ?? '90',
        10,
      ),
    },
    emailVerificationTtlHours: Number.parseInt(
      process.env.EMAIL_VERIFICATION_TTL_HOURS ?? '24',
      10,
    ),
    passwordResetTtlMinutes: Number.parseInt(
      process.env.PASSWORD_RESET_TTL_MINUTES ?? '30',
      10,
    ),
    passwordHash: {
      memoryCost: Number.parseInt(process.env.ARGON2_MEMORY_KIB ?? '19456', 10),
      timeCost: Number.parseInt(process.env.ARGON2_TIME_COST ?? '2', 10),
      parallelism: Number.parseInt(process.env.ARGON2_PARALLELISM ?? '1', 10),
    },
    passwordCompromiseDriver:
      process.env.PASSWORD_COMPROMISE_DRIVER ??
      (process.env.NODE_ENV === 'production' ? 'hibp' : 'local'),
  },
  email: {
    driver: process.env.EMAIL_DRIVER ?? 'mailpit',
    from: process.env.EMAIL_FROM ?? 'Roster Reminder <accounts@localhost>',
    webAppUrl: process.env.WEB_APP_URL ?? 'http://localhost:3001',
    smtp: {
      host: process.env.SMTP_HOST ?? 'localhost',
      port: Number.parseInt(process.env.SMTP_PORT ?? '1025', 10),
    },
    resendApiKey: process.env.RESEND_API_KEY,
  },
  throttling: {
    defaultLimit: Number.parseInt(
      process.env.THROTTLE_DEFAULT_LIMIT ?? '100',
      10,
    ),
    defaultTtlMs: Number.parseInt(
      process.env.THROTTLE_DEFAULT_TTL_MS ?? '60000',
      10,
    ),
  },
});
