import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isProduction = process.env.NODE_ENV === 'production';

// Fail closed in production if JWT_SECRET is missing or weak
let jwtSecret = process.env.JWT_SECRET?.trim() || '';
if (!jwtSecret || jwtSecret.includes('change-me') || jwtSecret.length < 32) {
  if (isProduction) {
    throw new Error('SECURITY ERROR: JWT_SECRET must be set to a strong >=32 char secret in production.');
  }
  // Safe ephemeral secret only for local dev if .env was not loaded
  jwtSecret = crypto.randomBytes(48).toString('hex');
  console.warn('[security] Generated ephemeral dev JWT_SECRET. Configure server/.env for persistent sessions.');
}

const allowedOrigins = (process.env.CLIENT_URL || 'http://localhost:5173')
  .split(',')
  .map((o) => o.trim())
  .filter((o) => o && o !== '*'); // Never permit wildcard '*'

export const config = {
  env: process.env.NODE_ENV || 'development',
  isProduction,
  port: Number(process.env.PORT) || 5000,
  allowedOrigins: allowedOrigins.length > 0 ? allowedOrigins : ['http://localhost:5173'],
  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '1h',
  bcryptSaltRounds: Math.max(10, Number(process.env.BCRYPT_SALT_ROUNDS) || 12),
  dbPath: process.env.DB_PATH
    ? path.resolve(__dirname, '..', process.env.DB_PATH)
    : path.resolve(__dirname, '../data/smartbook.db'),
  rateLimitWindowMs: Number(process.env.RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000,
  loginRateLimitMax: Number(process.env.RATE_LIMIT_LOGIN_MAX) || 5,
  registerRateLimitMax: Number(process.env.RATE_LIMIT_REGISTER_MAX) || 10,
  resetRateLimitMax: Number(process.env.RATE_LIMIT_RESET_MAX) || 5,
  bookingRateLimitMax: Number(process.env.RATE_LIMIT_BOOKING_MAX) || 10,
};
