// /api/notifications/* - the logged-in user's own in-app notifications (any role).
const express = require('express');
const pool = require('../config/db');
const { authenticate } = require('../middleware/auth');
const { route } = require('../utils/route');
const { positiveInt } = require('../utils/doctorValidators');
const notifications = require('../services/notificationService');

const router = express.Router();
router.use(authenticate);

// GET /api/notifications?limit=20
router.get('/', route(async (req, res) => {
  res.json(await notifications.listForUser(pool, req.user.id, req.query.limit));
}));

// POST /api/notifications/read-all
router.post('/read-all', route(async (req, res) => {
  res.json({ updated: await notifications.markAllRead(pool, req.user.id) });
}));

// POST /api/notifications/:id/read   (someone else's notification -> 404)
router.post('/:id/read', route(async (req, res) => {
  const id = positiveInt(req.params.id);
  if (!id || !(await notifications.markRead(pool, req.user.id, id))) return res.status(404).json({ message: 'Notification not found.' });
  res.json({ id, isRead: true });
}));

module.exports = router;
