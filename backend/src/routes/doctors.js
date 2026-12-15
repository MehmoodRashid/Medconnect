// /api/doctors/* - patient-facing doctor information. Only verified and demo doctors exist
// here; unverified/rejected doctors return 404 exactly like a missing doctor.
const express = require('express');
const pool = require('../config/db');
const { authenticate, requireRole } = require('../middleware/auth');
const { route, badRequest } = require('../utils/route');
const { positiveInt } = require('../utils/doctorValidators');
const appointments = require('../services/appointmentService');
const { PATIENT_VISIBLE_STATUSES, VERIFICATION_LABELS } = require('../services/questionnaireService');

const router = express.Router();
router.use(authenticate, requireRole('patient'));

// Public doctor fields only: no email, phone or licence number.
const DOCTOR_SQL = `
  SELECT d.user_id AS id, d.full_name AS fullName, d.specialty_id AS specialtyId, s.name AS specialtyName,
         d.qualifications, d.experience_years AS experienceYears, d.bio, d.verification_status AS verificationStatus,
         (SELECT MIN(CONCAT(a.slot_date, ' ', a.start_time)) FROM doctor_availability a
            LEFT JOIN appointments ap ON ap.active_slot_id = a.id
           WHERE a.doctor_id = d.user_id AND ap.id IS NULL AND TIMESTAMP(a.slot_date, a.start_time) > NOW()) AS nextAvailable,
         (SELECT COUNT(*) FROM doctor_availability a
            LEFT JOIN appointments ap ON ap.active_slot_id = a.id
           WHERE a.doctor_id = d.user_id AND ap.id IS NULL AND TIMESTAMP(a.slot_date, a.start_time) > NOW()) AS openSlots
    FROM doctor_profiles d
    JOIN users u ON u.id = d.user_id
    JOIN specialties s ON s.id = d.specialty_id
   WHERE u.is_active = 1 AND d.verification_status IN (?)`;

const shape = (r) => ({
  ...r,
  verificationLabel: VERIFICATION_LABELS[r.verificationStatus],
  isDemo: r.verificationStatus === 'demo',
  nextAvailable: r.nextAvailable || null,
  openSlots: Number(r.openSlots) || 0,
});

// GET /api/doctors?specialtyId=&q=   doctor directory
router.get('/', route(async (req, res) => {
  const params = [PATIENT_VISIBLE_STATUSES];
  let extra = '';
  if (req.query.specialtyId) {
    const sid = positiveInt(req.query.specialtyId);
    if (!sid) return badRequest(res, { specialtyId: 'Unknown specialty.' }, 'Invalid request.');
    extra += ' AND d.specialty_id = ?'; params.push(sid);
  }
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
  if (q) { extra += ' AND (d.full_name LIKE ? OR s.name LIKE ?)'; params.push(`%${q}%`, `%${q}%`); }
  const [rows] = await pool.query(`${DOCTOR_SQL}${extra} ORDER BY d.verification_status = 'verified' DESC, s.name, d.full_name LIMIT 200`, params);
  res.json({ doctors: rows.map(shape) });
}));

// GET /api/doctors/:id   doctor profile
router.get('/:id', route(async (req, res) => {
  const id = positiveInt(req.params.id);
  const [rows] = await pool.query(`${DOCTOR_SQL} AND d.user_id = ?`, [PATIENT_VISIBLE_STATUSES, id || 0]);
  if (!rows[0]) return res.status(404).json({ message: 'Doctor not found.' });
  res.json({ doctor: shape(rows[0]) });
}));

// GET /api/doctors/:id/slots   free future time slots for booking
router.get('/:id/slots', route(async (req, res) => {
  const id = positiveInt(req.params.id);
  const result = id && await appointments.listOpenSlotsForPatient(pool, id);
  if (!result) return res.status(404).json({ message: 'Doctor not found.' });
  res.json(result);
}));

module.exports = router;
