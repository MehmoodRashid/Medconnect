// Email one-time codes for sign-up verification and login (second step).
// Rules (config/env.js -> otp): 6 digits, valid 5 minutes, single use, max 5 wrong attempts,
// 60-second resend cooldown, max 5 emails per challenge. Only an HMAC of the code is stored,
// and codes are never returned by the API or written to logs.
const crypto = require('crypto');
const env = require('../config/env');
const mail = require('./mailService');
const { HttpError } = require('./doctorService');

const O = env.otp;
// Separate key derived from the server secret, so OTP hashes can't be checked without it.
const OTP_KEY = crypto.createHmac('sha256', env.jwtSecret).update('medconnect-otp-v1').digest();

const generateCode = () => String(crypto.randomInt(0, 10 ** O.length)).padStart(O.length, '0');
const hashCode = (challengeId, code) => crypto.createHmac('sha256', OTP_KEY).update(`${challengeId}:${code}`).digest('hex');
const sameHash = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));

// "ahmed.khan@gmail.com" -> "ah***@gmail.com"
function maskEmail(email) {
  const [local, domain] = String(email).split('@');
  return `${local.slice(0, Math.min(2, local.length))}***@${domain}`;
}

const publicChallenge = (challengeId, purpose, email) => ({
  otpRequired: true,
  challengeId,
  purpose,
  email: maskEmail(email),
  expiresInSeconds: O.ttlMinutes * 60,
  resendInSeconds: O.resendCooldownSeconds,
});

async function deliver(user, code, purpose) {
  try {
    await mail.sendOtpEmail({ to: user.email, name: user.fullName, code, purpose, minutes: O.ttlMinutes });
  } catch (err) {
    // Log the reason for the developer, never the code.
    console.error(`[mail] could not send ${purpose} code to user ${user.id}: ${err.code || ''} ${err.message}`);
    throw new HttpError(503, err.code === 'MAIL_NOT_CONFIGURED'
      ? 'Email delivery is not set up on this server yet, so the code could not be sent.'
      : 'We could not send the code to your email right now. Please try again in a minute.');
  }
}

// Starts a new challenge for this user/purpose (older unused ones stop working) and emails the code.
// user: { id, email, fullName }
async function createChallenge(db, user, purpose) {
  const challengeId = crypto.randomBytes(16).toString('hex');
  const code = generateCode();
  await db.query('UPDATE auth_otps SET consumed_at = NOW() WHERE user_id = ? AND purpose = ? AND consumed_at IS NULL', [user.id, purpose]);
  const [ins] = await db.query(
    `INSERT INTO auth_otps (challenge_id, user_id, purpose, code_hash, sent_at, expires_at)
     VALUES (?, ?, ?, ?, NOW(), DATE_ADD(NOW(), INTERVAL ? MINUTE))`,
    [challengeId, user.id, purpose, hashCode(challengeId, code), O.ttlMinutes]
  );
  try {
    await deliver(user, code, purpose);
  } catch (err) {
    await db.query('UPDATE auth_otps SET consumed_at = NOW() WHERE id = ?', [ins.insertId]);
    throw err;
  }
  return publicChallenge(challengeId, purpose, user.email);
}

async function loadForUpdate(conn, challengeId) {
  if (typeof challengeId !== 'string' || !/^[a-f0-9]{32}$/.test(challengeId)) return null;
  const [rows] = await conn.query(
    `SELECT o.id, o.user_id AS userId, o.purpose, o.code_hash AS codeHash, o.attempts, o.send_count AS sendCount,
            o.consumed_at AS consumedAt, (o.expires_at > NOW()) AS live,
            TIMESTAMPDIFF(SECOND, o.sent_at, NOW()) AS sinceSent,
            u.email, u.is_active AS isActive,
            COALESCE(p.full_name, d.full_name, u.display_name) AS fullName
       FROM auth_otps o
       JOIN users u ON u.id = o.user_id
       LEFT JOIN patient_profiles p ON p.user_id = u.id
       LEFT JOIN doctor_profiles d ON d.user_id = u.id
      WHERE o.challenge_id = ? FOR UPDATE`,
    [challengeId]
  );
  return rows[0] || null;
}

const NO_LONGER_VALID = 'This code is no longer valid. Please log in again to get a new code.';

// Checks a code. Returns { userId, purpose } once, then the challenge is used up.
async function verify(db, challengeId, code) {
  const conn = await db.getConnection();
  let failure = null;
  try {
    await conn.beginTransaction();
    const c = await loadForUpdate(conn, challengeId);
    if (!c || c.consumedAt || !Number(c.isActive)) throw new HttpError(400, NO_LONGER_VALID);
    if (!Number(c.live)) throw new HttpError(400, 'This code has expired. Request a new code.', { code: 'Code expired.' });
    if (c.attempts >= O.maxAttempts) throw new HttpError(429, 'Too many incorrect codes. Please log in again to get a new code.');
    if (typeof code !== 'string' || !new RegExp(`^\\d{${O.length}}$`).test(code)) {
      throw new HttpError(400, 'Enter the 6-digit code from the email.', { code: 'Enter the 6-digit code.' });
    }
    if (!sameHash(hashCode(challengeId, code), c.codeHash)) {
      const attempts = c.attempts + 1;
      const used = attempts >= O.maxAttempts;
      await conn.query(`UPDATE auth_otps SET attempts = ?${used ? ', consumed_at = NOW()' : ''} WHERE id = ?`, [attempts, c.id]);
      failure = used
        ? new HttpError(429, 'Too many incorrect codes. Please log in again to get a new code.')
        : new HttpError(400, `Incorrect code. ${O.maxAttempts - attempts} attempt${O.maxAttempts - attempts === 1 ? '' : 's'} left.`, { code: 'Incorrect code.' });
    } else {
      // Single use: only the first request that flips consumed_at succeeds.
      const [u] = await conn.query('UPDATE auth_otps SET consumed_at = NOW() WHERE id = ? AND consumed_at IS NULL', [c.id]);
      if (!u.affectedRows) throw new HttpError(400, NO_LONGER_VALID);
    }
    await conn.commit();
    if (failure) throw failure;
    return { userId: c.userId, purpose: c.purpose };
  } catch (err) {
    if (err !== failure) await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
}

// Sends a new code for the same challenge (after the cooldown). The previous code stops working.
async function resend(db, challengeId) {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const c = await loadForUpdate(conn, challengeId);
    if (!c || c.consumedAt || !Number(c.isActive)) throw new HttpError(400, NO_LONGER_VALID);
    const wait = O.resendCooldownSeconds - Number(c.sinceSent);
    if (wait > 0) {
      const e = new HttpError(429, `Please wait ${wait} seconds before requesting another code.`);
      e.retryAfter = wait;
      throw e;
    }
    if (c.sendCount >= O.maxSends) throw new HttpError(429, 'Too many codes requested. Please log in again later.');
    const code = generateCode();
    await deliver({ id: c.userId, email: c.email, fullName: c.fullName }, code, c.purpose); // nothing changes if this fails
    await conn.query(
      `UPDATE auth_otps SET code_hash = ?, attempts = 0, send_count = send_count + 1,
              sent_at = NOW(), expires_at = DATE_ADD(NOW(), INTERVAL ? MINUTE)
        WHERE id = ?`,
      [hashCode(challengeId, code), O.ttlMinutes, c.id]
    );
    await conn.commit();
    return publicChallenge(challengeId, c.purpose, c.email);
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
}

module.exports = { createChallenge, verify, resend, maskEmail, hashCode, generateCode };
