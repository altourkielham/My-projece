import { existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(here, '..');
/** Outside the project folder, so downloading a newer version never leaves the data behind. A database already inside the project stays where it is. */
export const DATA = process.env.BURAQ_DATA || (existsSync(resolve(ROOT, 'data/buraq.db')) ? resolve(ROOT, 'data') : resolve(homedir(), 'BuraqData'));

/** All settings come from environment variables so the same code runs for production and the isolated test database. */
export const config = {
  port: Number(process.env.PORT || 4000),
  host: process.env.HOST || '0.0.0.0',
  dbPath: process.env.BURAQ_DB || resolve(DATA, 'buraq.db'),
  uploadsDir: process.env.BURAQ_UPLOADS || resolve(DATA, 'uploads'),
  /** Photos of money transfers: personal, so they live outside the public uploads folder. */
  receiptsDir: process.env.BURAQ_RECEIPTS || resolve(process.env.BURAQ_UPLOADS || resolve(DATA, 'uploads'), '../receipts'),
  backupsDir: process.env.BURAQ_BACKUPS || resolve(DATA, 'backups'),
  appsDir: process.env.BURAQ_APPS || resolve(ROOT, '..'),
  env: process.env.NODE_ENV || 'development',
  /** 'here': the admin app opens only on the computer Buraq runs on. 'computers': on any computer, never on a phone (a rented server has nobody sitting at it). */
  adminFrom: (process.env.BURAQ_ADMIN_FROM || (process.env.NODE_ENV === 'production' ? 'computers' : 'here')) as 'here' | 'computers',
  /** The phone apps, handed out by the server itself. */
  apkDir: process.env.BURAQ_APK || resolve(ROOT, '../../apk'),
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
  /** Other sites that may call this server. None by default: the apps are served from the same address. */
  corsOrigins: (process.env.BURAQ_CORS || '').split(',').map((s) => s.trim()).filter(Boolean),
  sessionDays: Number(process.env.BURAQ_SESSION_DAYS || 30),
  /** Managers' sessions end after this many days without use. */
  adminIdleDays: 7,
  scryptN: Number(process.env.BURAQ_SCRYPT_N || 16384), scryptP: 5,
  /** Multiplies the general request limits; load tests raise it. */
  rateScale: Number(process.env.BURAQ_RATE_SCALE || 1),
  rateLimit: { maxFails: 5, windowMs: 10 * 60_000, lockMs: 10 * 60_000 },
};
for (const d of [dirname(config.dbPath), config.uploadsDir, config.backupsDir, config.receiptsDir]) mkdirSync(d, { recursive: true, mode: 0o700 }); // closed to other accounts of this computer
