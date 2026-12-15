// Authentication: sign-up, two-step login with an email one-time code, refresh, logout.
//
//   Sign-up:  POST /register/patient | /register/doctor  -> account created (email not yet verified),
//             code emailed  -> POST /otp/verify  -> email verified + session started
//   Login:    POST /login (email + password)  -> code emailed (no session yet)
//             -> POST /otp/verify  -> session started (access + refresh cookies)
//   No cookie/token is ever issued before a correct code. Codes go to the user's own registered
//   email; the sender is MAIL_FROM (bscs2380227@szabist.pk).
const express = require('express');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const pool = require('../config/db');
const { authenticate } = require('../middleware/auth');
const { validatePatientRegistration, EMAIL_RE, normalizeEmail } = require('../utils/validators');
const { validateDoctorRegistration } = require('../utils/doctorValidators');
const otp = require('../services/otpService');
const session = require('../services/sessionService');
const { HttpError } = require('../services/doctorService');
const { route } = require('../utils/route');

const router = express.Router();

// Used so a login for an unknown email takes about as long as a real one (avoids revealing which emails exist).
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password-1', 10);

const limiter = (windowMinutes, limit, message) => rateLimit({
  windowMs: windowMinutes * 60 * 1000,
  limit,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message },
});
const loginLimiter = limiter(15, 20, 'Too many attempts. Please try again in a few minutes.');
const registerLimiter = limiter(60, 10, 'Too many registrations from this network. Please try again later.');
const otpVerifyLimiter = limiter(15, 30, 'Too many code attempts. Please try again in a few minutes.');
const otpResendLimiter = limiter(15, 10, 'Too many code requests. Please try again in a few minutes.');
const refreshLimiter = limiter(15, 120, 'Too many requests. Please try again in a few minutes.');

async function getSessionUser(userId) {
  const [rows] = await pool.query(
    `SELECT u.id, u.email, u.role, COALESCE(p.full_name, d.full_name, u.display_name) AS fullName
       FROM users u
       LEFT JOIN patient_profiles p ON p.user_id = u.id
       LEFT JOIN doctor_profiles  d ON d.user_id = u.id
      WHERE u.id = ?`,
    [userId]
  );
  return rows[0] || null;
}

// Sends known errors as { message, errors } (same format as everywhere else).
function sendError(res, err, next) {
  if (err instanceof HttpError) {
    if (err.retryAfter) res.set('Retry-After', String(err.retryAfter));
    return res.status(err.status).json(err.errors ? { message: err.message, errors: err.errors } : { message: err.message });
  }
  return next(err);
}

const DUPLICATE = { message: 'An account with this email already exists. Log in instead (unverified accounts get a new verification code when they log in).', errors: { email: 'This email is already registered.' } };

// After the account row(s) are committed: email the verification code.
async function startVerification(res, userId, next) {
  try {
    const user = await getSessionUser(userId);
    const challenge = await otp.createChallenge(pool, user, 'register');
    res.status(201).json(challenge);
  } catch (err) {
    if (err instanceof HttpError && err.status === 503) {
      return res.status(503).json({ message: `Your account was created, but ${err.message.charAt(0).toLowerCase()}${err.message.slice(1)} Log in later to receive a new verification code.` });
    }
    sendError(res, err, next);
  }
}

// POST /api/auth/register/patient
router.post('/register/patient', registerLimiter, route(async (req, res, next) => {
  const { errors, value } = validatePatientRegistration(req.body);
  if (Object.keys(errors).length) return res.status(400).json({ message: 'Please fix the highlighted fields.', errors });

  const conn = await pool.getConnection();
  let userId;
  try {
    const hash = await bcrypt.hash(value.password, 10);
    await conn.beginTransaction();
    const [result] = await conn.query(
      'INSERT INTO users (email, password_hash, role) VALUES (?, ?, ?)',
      [value.email, hash, 'patient']
    );
    await conn.query(
      `INSERT INTO patient_profiles
         (user_id, full_name, date_of_birth, gender, phone, address,
          emergency_contact_name, emergency_contact_phone, known_conditions, allergies)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [result.insertId, value.fullName, value.dateOfBirth, value.gender, value.phone, value.address,
       value.emergencyContactName, value.emergencyContactPhone, value.knownConditions, value.allergies]
    );
    await conn.commit();
    userId = result.insertId;
  } catch (err) {
    await conn.rollback().catch(() => {});
    if (err.code === 'ER_DUP_ENTRY') return res.status(409).json(DUPLICATE);
    return next(err);
  } finally {
    conn.release();
  }
  await startVerification(res, userId, next);
}));

// POST /api/auth/register/doctor
// Self-registered doctors always start as 'unverified' (admin approval), in addition to email verification.
router.post('/register/doctor', registerLimiter, route(async (req, res, next) => {
  const { errors, value } = validateDoctorRegistration(req.body);
  if (Object.keys(errors).length) return res.status(400).json({ message: 'Please fix the highlighted fields.', errors });

  const conn = await pool.getConnection();
  let userId;
  try {
    const [sp] = await conn.query('SELECT id FROM specialties WHERE id = ?', [value.specialtyId]);
    if (!sp.length) return res.status(400).json({ message: 'Please fix the highlighted fields.', errors: { specialtyId: 'Select a valid specialty.' } });
    const hash = await bcrypt.hash(value.password, 10);
    await conn.beginTransaction();
    const [result] = await conn.query(
      'INSERT INTO users (email, password_hash, role) VALUES (?, ?, ?)',
      [value.email, hash, 'doctor']
    );
    await conn.query(
      `INSERT INTO doctor_profiles
         (user_id, full_name, specialty_id, qualifications, license_number, experience_years, bio, phone, verification_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'unverified')`,
      [result.insertId, value.fullName, value.specialtyId, value.qualifications, value.licenseNumber,
       value.experienceYears, value.bio, value.phone]
    );
    await conn.commit();
    userId = result.insertId;
  } catch (err) {
    await conn.rollback().catch(() => {});
    if (err.code === 'ER_DUP_ENTRY') return res.status(409).json(DUPLICATE);
    return next(err);
  } finally {
    conn.release();
  }
  await startVerification(res, userId, next);
}));

// POST /api/auth/login   step 1: check email + password, then email a code (all roles).
router.post('/login', loginLimiter, async (req, res, next) => {
  try {
    const email = normalizeEmail(req.body.email);
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    if (!EMAIL_RE.test(email) || !password) {
      return res.status(400).json({ message: 'Enter your email and password.' });
    }

    const [rows] = await pool.query('SELECT id, password_hash, is_active, email_verified_at AS verifiedAt FROM users WHERE email = ?', [email]);
    const row = rows[0];
    const ok = await bcrypt.compare(password, row ? row.password_hash : DUMMY_HASH);
    if (!row || !ok || !row.is_active) {
      return res.status(401).json({ message: 'Incorrect email or password.' });
    }
    const user = await getSessionUser(row.id);
    // Accounts whose email was never verified get a verification code instead of a login code.
    const challenge = await otp.createChallenge(pool, user, row.verifiedAt ? 'login' : 'register');
    res.json(challenge);
  } catch (err) {
    sendError(res, err, next);
  }
});

// POST /api/auth/otp/verify  { challengeId, code }   step 2: start the session
router.post('/otp/verify', otpVerifyLimiter, async (req, res, next) => {
  try {
    const { challengeId, code } = req.body || {};
    const result = await otp.verify(pool, challengeId, typeof code === 'string' ? code.trim() : code);
    if (result.purpose === 'register') {
      await pool.query('UPDATE users SET email_verified_at = NOW() WHERE id = ? AND email_verified_at IS NULL', [result.userId]);
    }
    const user = await getSessionUser(result.userId);
    await session.issue(pool, res, user);
    res.json({ user, verified: result.purpose === 'register' });
  } catch (err) {
    sendError(res, err, next);
  }
});

// POST /api/auth/otp/resend  { challengeId }   new code for the same challenge (60-second cooldown)
router.post('/otp/resend', otpResendLimiter, async (req, res, next) => {
  try {
    res.json(await otp.resend(pool, (req.body || {}).challengeId));
  } catch (err) {
    sendError(res, err, next);
  }
});

// POST /api/auth/refresh   new access token from the refresh cookie (the refresh token is replaced)
router.post('/refresh', refreshLimiter, async (req, res, next) => {
  try {
    const userId = await session.rotate(pool, req, res);
    if (!userId) {
      session.clear(res);
      return res.status(401).json({ message: 'Your session has expired. Please log in again.' });
    }
    res.json({ user: await getSessionUser(userId) });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/logout   revokes the refresh token and clears both cookies
router.post('/logout', async (req, res, next) => {
  try {
    await session.revokeCurrent(pool, req);
    session.clear(res);
    res.json({ message: 'Logged out.' });
  } catch (err) {
    next(err);
  }
});

// GET /api/auth/me   (lets the frontend restore the session after a page refresh)
router.get('/me', authenticate, async (req, res, next) => {
  try {
    const user = await getSessionUser(req.user.id);
    res.json({ user });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
