// authenticate: who is calling?   requireRole: are they allowed to do this?
// Every protected route must use both (authorization is enforced here on the server, not in React).
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const pool = require('../config/db');

async function authenticate(req, res, next) {
  try {
    const token = req.cookies && req.cookies[env.cookieName];
    if (!token) return res.status(401).json({ message: 'Please log in to continue.' });

    let payload;
    try {
      payload = jwt.verify(token, env.jwtSecret);
    } catch {
      return res.status(401).json({ message: 'Your session has expired. Please log in again.' });
    }
    // Only access tokens issued after the email code step are accepted (older 8-hour tokens are not).
    if (payload.type !== 'access') return res.status(401).json({ message: 'Your session has expired. Please log in again.' });

    // Re-check the database so deactivated users or changed roles take effect immediately.
    const [rows] = await pool.query('SELECT id, role, is_active, email_verified_at AS verifiedAt FROM users WHERE id = ?', [payload.sub]);
    const user = rows[0];
    if (!user || !user.is_active || !user.verifiedAt) return res.status(401).json({ message: 'Please log in to continue.' });

    req.user = { id: user.id, role: user.role };
    next();
  } catch (err) {
    next(err);
  }
}

const requireRole = (...roles) => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.role)) {
    return res.status(403).json({ message: 'You do not have permission to do that.' });
  }
  next();
};

module.exports = { authenticate, requireRole };
