// GET /api/specialties - public reference list (used by doctor registration).
const express = require('express');
const pool = require('../config/db');
const { route } = require('../utils/route');

const router = express.Router();

router.get('/', route(async (req, res) => {
  const [rows] = await pool.query('SELECT id, name, description FROM specialties ORDER BY name');
  res.json({ specialties: rows });
}));

module.exports = router;
