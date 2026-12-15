// In-app notifications (notifications table). Every read/update is limited to the
// logged-in user's own rows (user_id = ?).

// db can be the pool or a transaction connection, so a notification is saved together
// with the change it describes.
async function notify(db, userId, type, message, link = null) {
  await db.query(
    'INSERT INTO notifications (user_id, type, message, link) VALUES (?, ?, ?, ?)',
    [userId, type.slice(0, 50), message.slice(0, 500), link ? link.slice(0, 255) : null]
  );
}

async function listForUser(db, userId, limit = 20) {
  const n = Math.min(Math.max(Number(limit) || 20, 1), 100);
  const [rows] = await db.query(
    `SELECT id, type, message, link, is_read AS isRead, created_at AS createdAt
       FROM notifications WHERE user_id = ?
      ORDER BY created_at DESC, id DESC LIMIT ?`,
    [userId, n]
  );
  const [[c]] = await db.query('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND is_read = 0', [userId]);
  return { notifications: rows.map((r) => ({ ...r, isRead: Boolean(r.isRead) })), unreadCount: Number(c.n) };
}

// Returns false when the notification does not exist or belongs to someone else.
async function markRead(db, userId, id) {
  const [r] = await db.query('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?', [id, userId]);
  if (r.affectedRows) return true;
  const [rows] = await db.query('SELECT id FROM notifications WHERE id = ? AND user_id = ?', [id, userId]);
  return rows.length > 0; // already read
}

async function markAllRead(db, userId) {
  const [r] = await db.query('UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0', [userId]);
  return r.affectedRows;
}

module.exports = { notify, listForUser, markRead, markAllRead };
