import pino, { type DestinationStream, type Logger } from 'pino';
import type { AppConfig } from './env.ts';

export const SENSITIVE_LOG_PATHS = [
  'req.body',
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers.set-cookie',
  'req.headers["x-csrf-token"]',
  'newPassword',
  'currentPassword',
  'csrfToken',
  '*.newPassword',
  '*.currentPassword',
  '*.csrfToken',
  'password',
  'token',
  'accessToken',
  'refreshToken',
  'secret',
  'DATABASE_URL',
  'connectionString',
  '*.password',
  '*.token',
  '*.accessToken',
  '*.refreshToken',
  '*.secret',
];

export function createLogger(config: AppConfig, destination?: DestinationStream): Logger {
  const options = {
    level: config.LOG_LEVEL,
    redact: {
      paths: SENSITIVE_LOG_PATHS,
      censor: '[REDACTED]',
    },
  };
  return destination ? pino(options, destination) : pino(options);
}
