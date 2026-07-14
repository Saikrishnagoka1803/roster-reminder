import Joi from 'joi';

const nodeEnvironments = ['development', 'test', 'staging', 'production'];
const logLevels = [
  'fatal',
  'error',
  'warn',
  'info',
  'debug',
  'trace',
  'silent',
];

export const environmentSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid(...nodeEnvironments)
    .default('development'),
  PORT: Joi.number().port().default(3000),
  API_PREFIX: Joi.string()
    .pattern(/^[a-zA-Z0-9][a-zA-Z0-9/_-]*$/)
    .default('api/v1'),
  CORS_ORIGINS: Joi.string().allow('').default(''),
  BODY_LIMIT: Joi.string()
    .pattern(/^\d+(?:b|kb|mb)$/i)
    .default('100kb'),
  DATABASE_URL: Joi.string()
    .uri({ scheme: ['postgres', 'postgresql'] })
    .required(),
  LOG_LEVEL: Joi.string()
    .valid(...logLevels)
    .default('info'),
  EMAIL_VERIFICATION_TTL_HOURS: Joi.number()
    .integer()
    .min(1)
    .max(168)
    .default(24),
  ARGON2_MEMORY_KIB: Joi.number().integer().min(8192).default(19456),
  ARGON2_TIME_COST: Joi.number().integer().min(1).max(10).default(2),
  ARGON2_PARALLELISM: Joi.number().integer().min(1).max(16).default(1),
  JWT_ACCESS_SECRET: Joi.when('NODE_ENV', {
    is: 'production',
    then: Joi.string().min(32).required(),
    otherwise: Joi.string()
      .min(32)
      .default('development-only-jwt-secret-change-me'),
  }),
  JWT_ISSUER: Joi.string().min(1).default('roster-reminder-api'),
  JWT_AUDIENCE: Joi.string().min(1).default('roster-reminder-clients'),
  JWT_ACCESS_TTL: Joi.string()
    .pattern(/^\d+(?:s|m|h)$/)
    .default('15m'),
  REFRESH_INACTIVITY_DAYS: Joi.number().integer().min(1).max(90).default(30),
  REFRESH_ABSOLUTE_DAYS: Joi.number().integer().min(1).max(365).default(90),
  PASSWORD_RESET_TTL_MINUTES: Joi.number()
    .integer()
    .min(5)
    .max(1440)
    .default(30),
  PASSWORD_COMPROMISE_DRIVER: Joi.when('NODE_ENV', {
    is: 'production',
    then: Joi.string().valid('hibp').required(),
    otherwise: Joi.string().valid('local', 'hibp').default('local'),
  }),
  EMAIL_DRIVER: Joi.when('NODE_ENV', {
    is: 'production',
    then: Joi.string().valid('resend').required(),
    otherwise: Joi.string()
      .valid('memory', 'mailpit', 'resend')
      .default('mailpit'),
  }),
  EMAIL_FROM: Joi.string()
    .min(3)
    .default('Roster Reminder <accounts@localhost>'),
  WEB_APP_URL: Joi.string()
    .uri({ scheme: ['http', 'https'] })
    .default('http://localhost:3001'),
  SMTP_HOST: Joi.string().default('localhost'),
  SMTP_PORT: Joi.number().port().default(1025),
  RESEND_API_KEY: Joi.when('EMAIL_DRIVER', {
    is: 'resend',
    then: Joi.string().min(1).required(),
    otherwise: Joi.string().optional(),
  }),
  THROTTLE_DEFAULT_LIMIT: Joi.number().integer().min(1).default(100),
  THROTTLE_DEFAULT_TTL_MS: Joi.number().integer().min(1000).default(60000),
});
