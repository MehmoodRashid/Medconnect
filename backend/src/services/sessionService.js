// Sessions after a successful OTP: a short-lived access token (JWT, cookie "medconnect_token")
// and a refresh token (random, cookie "medconnect_refresh", only sent to /api/auth).
// Refresh tokens are stored as SHA-256 hashes, rotated on every use and revoked at logout.
// Presenting an already-used refresh token revokes all of that user's sessions (theft protection).
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const env = require('../config/env');

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

function cookieOptions(maxAgeMs, path = '/') {
  return { httpOnly: true, sameSite: 'lax', secure: env.isProduction, maxAge: maxAgeMs, path };
}

function signAccessToken(user) {
  return jwt.sign({ role: user.role, type: 'access' }, env.jwtSecret, {
    subject: String(user.id),
    expiresIn: `${env.accessTokenMinutes}m`,
  });
}

// Issues both tokens. db may be a transaction connection.
async function issue(db, res, user) {
  const refresh = crypto.randomBytes(32).toString('base64url');
  await db.query(
    'INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES (?, ?, DATE_ADD(NOW(), INTERVAL ? DAY))',
    [user.id, sha256(refresh), env.refreshTokenDays]
  );
  res.cookie(env.cookieName, signAccessToken(user), cookieOptions(env.accessTokenMinutes * 60 * 1000));
  res.cookie(env.refreshCookieName, refresh, cookieOptions(env.refreshTokenDays * 86400 * 1000, '/api/auth'));
}

function clear(res) {
  res.clearCookie(env.cookieName, { path: '/' });
  res.clearCookie(env.refreshCookieName, { path: '/api/auth' });
}

// Returns the user id for a valid refresh cookie and replaces the token, or null.
async function rotate(db, req, res) {
  const token = req.cookies && req.cookies[env.refreshCookieName];
  if (!token || typeof token !== 'string' || token.length > 100) return null;
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [rows] = await conn.query(
      `SELECT r.id, r.user_id AS userId, r.revoked_at AS revokedAt, (r.expires_at > NOW()) AS live,
              u.role, u.is_active AS isActive, u.email_verified_at AS verifiedAt
         FROM refresh_tokens r JOIN users u ON u.id = r.user_id
        WHERE r.token_hash = ? FOR UPDATE`,
      [sha256(token)]
    );
    const r = rows[0];
    if (!r) { await conn.commit(); return null; }
    if (r.revokedAt) {
      // An old token came back: someone may have copied it. End every session of this user.
      await conn.query('UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = ? AND revoked_at IS NULL', [r.userId]);
      await conn.commit();
      return null;
    }
    if (!Number(r.live) || !Number(r.isActive) || !r.verifiedAt) {
      await conn.query('UPDATE refresh_tokens SET revoked_at = NOW() WHERE id = ?', [r.id]);
      await conn.commit();
      return null;
    }
    await conn.query('UPDATE refresh_tokens SET revoked_at = NOW() WHERE id = ?', [r.id]);
    await issue(conn, res, { id: r.userId, role: r.role });
    await conn.commit();
    return r.userId;
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
}

async function revokeCurrent(db, req) {
  const token = req.cookies && req.cookies[env.refreshCookieName];
  if (token && typeof token === 'string' && token.length <= 100) {
    await db.query('UPDATE refresh_tokens SET revoked_at = NOW() WHERE token_hash = ? AND revoked_at IS NULL', [sha256(token)]);
  }
}

// Used when an admin deactivates an account.
async function revokeAllForUser(db, userId) {
  await db.query('UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = ? AND revoked_at IS NULL', [userId]);
}

module.exports = { issue, clear, rotate, revokeCurrent, revokeAllForUser };
