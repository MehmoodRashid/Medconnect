// Loads .env and refuses to start if something important is missing.
require('dotenv').config();

const missing = ['DB_HOST', 'DB_USER', 'DB_NAME', 'JWT_SECRET'].filter(
  (k) => !process.env[k]
);
if (missing.length) {
  console.error(`Missing required .env values: ${missing.join(', ')}`);
  console.error('Copy backend/.env.example to backend/.env and fill it in.');
  process.exit(1);
}
if (process.env.JWT_SECRET.length < 32 || process.env.JWT_SECRET.startsWith('replace_with')) {
  console.error('JWT_SECRET is too short or still the placeholder. Generate a real one (see .env.example).');
  process.exit(1);
}

const isProduction = process.env.NODE_ENV === 'production';
const bool = (v, dflt) => (v === undefined || v === '' ? dflt : ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase()));

// Outgoing email (one-time codes). Only real SMTP delivery exists - there is no console or
// file "delivery" of codes. Credentials come from .env only and never reach the frontend.
const mail = {
  provider: (process.env.MAIL_PROVIDER || 'smtp').toLowerCase(),
  from: process.env.MAIL_FROM || 'bscs2380227@szabist.pk',
  fromName: process.env.MAIL_FROM_NAME || 'MedConnect',
  host: process.env.SMTP_HOST || '',
  port: Number(process.env.SMTP_PORT) || 587,
  username: process.env.SMTP_USERNAME || '',
  password: process.env.SMTP_PASSWORD || '',
  auth: bool(process.env.SMTP_AUTH, true),
  startTls: bool(process.env.SMTP_STARTTLS, true),
  // Port 465 uses TLS from the first byte ("SMTPS"); 587 uses STARTTLS.
  secure: bool(process.env.SMTP_SECURE, Number(process.env.SMTP_PORT) === 465),
};
mail.configured = mail.provider === 'smtp' && Boolean(mail.host) && (!mail.auth || (Boolean(mail.username) && Boolean(mail.password)));

if (mail.provider !== 'smtp') {
  console.error(`MAIL_PROVIDER="${mail.provider}" is not supported. Use MAIL_PROVIDER=smtp.`);
  process.exit(1);
}
if (!mail.configured) {
  const msg = 'Email (SMTP) is not configured: set SMTP_HOST, SMTP_USERNAME and SMTP_PASSWORD in backend/.env. Without it, nobody can receive login codes.';
  if (isProduction) { console.error(msg); process.exit(1); }
  console.warn(`WARNING: ${msg}`);
}

module.exports = {
  port: Number(process.env.PORT) || 5000,
  isProduction,
  db: {
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME,
  },
  jwtSecret: process.env.JWT_SECRET,
  // Short-lived access token (cookie medconnect_token) + longer refresh token (cookie medconnect_refresh).
  accessTokenMinutes: Number(process.env.ACCESS_TOKEN_MINUTES) || 15,
  refreshTokenDays: Number(process.env.REFRESH_TOKEN_DAYS) || 7,
  corsOrigin: process.env.CORS_ORIGIN || null,
  cookieName: 'medconnect_token',
  refreshCookieName: 'medconnect_refresh',
  mail,
  otp: {
    length: 6,
    ttlMinutes: 5,
    maxAttempts: 5,
    resendCooldownSeconds: 60,
    maxSends: 5,
  },
  priceStaleDays: Number(process.env.PRICE_STALE_DAYS) || 30,
};
