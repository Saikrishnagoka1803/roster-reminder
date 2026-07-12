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
});
