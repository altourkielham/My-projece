import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(here, '..');

/** All settings come from environment variables so the same code runs for production and the isolated test database. */
export const config = {
  port: Number(process.env.PORT || 4000),
  host: process.env.HOST || '0.0.0.0',
  dbPath: process.env.BURAQ_DB || resolve(ROOT, 'data/buraq.db'),
  uploadsDir: process.env.BURAQ_UPLOADS || resolve(ROOT, 'data/uploads'),
  /** Photos of money transfers: personal, so they live outside the public uploads folder. */
  receiptsDir: process.env.BURAQ_RECEIPTS || resolve(process.env.BURAQ_UPLOADS || resolve(ROOT, 'data/uploads'), '../receipts'),
  backupsDir: process.env.BURAQ_BACKUPS || resolve(ROOT, 'data/backups'),
  appsDir: process.env.BURAQ_APPS || resolve(ROOT, '..'),
  env: process.env.NODE_ENV || 'development',
  timezone: process.env.BURAQ_TZ || 'Asia/Damascus',
  /** Dev-only helpers (OTP/e-mail outbox readable over HTTP). NEVER enable in production. */
  devOutbox: process.env.BURAQ_DEV_OUTBOX === '1',
  googleClientId: process.env.GOOGLE_CLIENT_ID || '',
  smsWebhook: process.env.SMS_WEBHOOK_URL || '', emailWebhook: process.env.EMAIL_WEBHOOK_URL || '', webhookToken: process.env.MESSAGE_WEBHOOK_TOKEN || '',
  /** Login codes through Telegram's official Gateway (needs only an access token). */
  telegramToken: process.env.TELEGRAM_GATEWAY_TOKEN || '', telegramUrl: process.env.BURAQ_TELEGRAM_TEST_ORIGIN || 'https://gatewayapi.telegram.org',
  /** SMSGate (sms-gate.app): an Android phone with a SIM card sends the messages. URL only for its local or private server. */
  smsgateUser: process.env.SMSGATE_USERNAME || '', smsgatePass: process.env.SMSGATE_PASSWORD || '', smsgateUrl: (process.env.SMSGATE_URL || 'https://api.sms-gate.app/3rdparty/v1/message').replace(/\/$/, ''),
  /** Contact the push services may use if something is wrong with this server (mailto: or https:). */
  pushContact: process.env.PUSH_CONTACT || 'mailto:admin@example.com',
  /** Test-only: a local stand-in for the push services. NEVER set in production. */
  pushTestOrigin: process.env.BURAQ_PUSH_TEST_ORIGIN || '',
  corsOrigins: (process.env.BURAQ_CORS || '*').split(','),
  sessionDays: Number(process.env.BURAQ_SESSION_DAYS || 30),
  scryptN: Number(process.env.BURAQ_SCRYPT_N || 16384),
  rateLimit: { maxFails: 5, windowMs: 10 * 60_000, lockMs: 10 * 60_000 },
};
mkdirSync(dirname(config.dbPath), { recursive: true });
mkdirSync(config.uploadsDir, { recursive: true });
mkdirSync(config.backupsDir, { recursive: true });
mkdirSync(config.receiptsDir, { recursive: true });
