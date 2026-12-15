// /api/appointments/* - a patient's own appointments (request, list, cancel).
// Doctors manage appointments through /api/doctor/appointments.
const express = require('express');
const pool = require('../config/db');
const { authenticate, requireRole } = require('../middleware/auth');
const { route, badRequest } = require('../utils/route');
const v = require('../utils/doctorValidators');
const appointments = require('../services/appointmentService');

const router = express.Router();
router.use(authenticate, requireRole('patient'));

// GET /api/appointments
router.get('/', route(async (req, res) => {
  res.json({ appointments: await appointments.listForPatient(pool, req.user.id) });
}));

// POST /api/appointments  { availabilityId, submissionId?, reason? }
router.post('/', route(async (req, res) => {
  const { errors, value } = v.validateBooking(req.body);
  if (Object.keys(errors).length) return badRequest(res, errors);
  res.status(201).json({ appointment: await appointments.book(pool, req.user.id, value) });
}));

// POST /api/appointments/:id/cancel  { reason? }
router.post('/:id/cancel', route(async (req, res) => {
  const id = v.positiveInt(req.params.id);
  if (!id) return res.status(404).json({ message: 'Appointment not found.' });
  const r = v.validateReason(req.body, { required: false, min: 3 });
  if (r.error) return badRequest(res, { reason: r.error });
  res.json({ appointment: await appointments.cancelByPatient(pool, req.user.id, id, r.value) });
}));

module.exports = router;
