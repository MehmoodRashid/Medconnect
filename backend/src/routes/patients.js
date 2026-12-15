const express = require('express');
const pool = require('../config/db');
const { authenticate, requireRole } = require('../middleware/auth');
const { validateProfileUpdate } = require('../utils/validators');

const router = express.Router();
router.use(authenticate, requireRole('patient'));

const PROFILE_SQL = `
  SELECT p.user_id AS id, u.email, p.full_name AS fullName, p.date_of_birth AS dateOfBirth,
         p.gender, p.phone, p.address, p.emergency_contact_name AS emergencyContactName,
         p.emergency_contact_phone AS emergencyContactPhone,
         p.known_conditions AS knownConditions, p.allergies
    FROM patient_profiles p JOIN users u ON u.id = p.user_id
   WHERE p.user_id = ?`;

// GET /api/patients/me  - the id comes from the login token, never from the URL,
// so a patient can only ever read their own profile.
router.get('/me', async (req, res, next) => {
  try {
    const [rows] = await pool.query(PROFILE_SQL, [req.user.id]);
    if (!rows[0]) return res.status(404).json({ message: 'Profile not found.' });
    res.json({ profile: rows[0] });
  } catch (err) {
    next(err);
  }
});

// PUT /api/patients/me
router.put('/me', async (req, res, next) => {
  try {
    const { errors, value } = validateProfileUpdate(req.body);
    if (Object.keys(errors).length) return res.status(400).json({ message: 'Please fix the highlighted fields.', errors });

    await pool.query(
      `UPDATE patient_profiles
          SET full_name = ?, date_of_birth = ?, gender = ?, phone = ?, address = ?,
              emergency_contact_name = ?, emergency_contact_phone = ?, known_conditions = ?, allergies = ?
        WHERE user_id = ?`,
      [value.fullName, value.dateOfBirth, value.gender, value.phone, value.address,
       value.emergencyContactName, value.emergencyContactPhone, value.knownConditions, value.allergies, req.user.id]
    );
    const [rows] = await pool.query(PROFILE_SQL, [req.user.id]);
    res.json({ profile: rows[0] });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
