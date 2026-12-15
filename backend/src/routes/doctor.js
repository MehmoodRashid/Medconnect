// /api/doctor/* - the logged-in doctor's own dashboard, profile, appointments and availability.
// Every route requires role 'doctor'; the doctor id always comes from the login token.
const express = require('express');
const pool = require('../config/db');
const { authenticate, requireRole } = require('../middleware/auth');
const { route, badRequest } = require('../utils/route');
const v = require('../utils/doctorValidators');
const doctors = require('../services/doctorService');
const appointments = require('../services/appointmentService');

const router = express.Router();
router.use(authenticate, requireRole('doctor'));

const idParam = (req) => v.positiveInt(req.params.id);
const notFound = (res, what = 'Appointment') => res.status(404).json({ message: `${what} not found.` });

// GET /api/doctor/dashboard
router.get('/dashboard', route(async (req, res) => {
  res.json({ dashboard: await doctors.getDashboard(pool, req.user.id) });
}));

// GET /api/doctor/profile
router.get('/profile', route(async (req, res) => {
  const profile = await doctors.getProfile(pool, req.user.id);
  if (!profile) return notFound(res, 'Doctor profile');
  res.json({ profile });
}));

// PUT /api/doctor/profile   (verification fields are administrator-only)
router.put('/profile', route(async (req, res) => {
  const { errors, value, adminFieldAttempt } = v.validateDoctorProfileUpdate(req.body);
  if (adminFieldAttempt) return res.status(403).json({ message: 'Verification status can only be changed by an administrator.' });
  if (Object.keys(errors).length) return badRequest(res, errors);
  res.json({ profile: await doctors.updateProfile(pool, req.user.id, value) });
}));

// GET /api/doctor/appointments?view=requests|upcoming|awaiting|completed|cancelled|all
router.get('/appointments', route(async (req, res) => {
  const view = req.query.view || 'all';
  if (!Object.prototype.hasOwnProperty.call(appointments.VIEWS, view)) return badRequest(res, { view: 'Unknown view.' }, 'Invalid request.');
  res.json({ appointments: await appointments.listForDoctor(pool, req.user.id, view) });
}));

// GET /api/doctor/appointments/:id   (appointment + permitted patient info + attached assessment)
router.get('/appointments/:id', route(async (req, res) => {
  const id = idParam(req);
  const detail = id && await appointments.getForDoctor(pool, req.user.id, id);
  if (!detail) return notFound(res);
  res.json(detail);
}));

// POST /api/doctor/appointments/:id/accept | /complete
for (const action of ['accept', 'complete']) {
  router.post(`/appointments/:id/${action}`, route(async (req, res) => {
    const id = idParam(req);
    if (!id) return notFound(res);
    res.json(await appointments.doctorAction(pool, req.user.id, id, action));
  }));
}

// POST /api/doctor/appointments/:id/cancel  { reason }   (declines a request or cancels a scheduled one)
router.post('/appointments/:id/cancel', route(async (req, res) => {
  const id = idParam(req);
  if (!id) return notFound(res);
  const r = v.validateReason(req.body, { required: true });
  if (r.error) return badRequest(res, { reason: r.error });
  res.json(await appointments.doctorAction(pool, req.user.id, id, 'cancel', { reason: r.value }));
}));

// POST /api/doctor/appointments/:id/reschedule  { availabilityId }
router.post('/appointments/:id/reschedule', route(async (req, res) => {
  const id = idParam(req);
  if (!id) return notFound(res);
  const availabilityId = v.positiveInt(req.body && req.body.availabilityId);
  if (!availabilityId) return badRequest(res, { availabilityId: 'Choose one of your free time slots.' });
  res.json(await appointments.doctorAction(pool, req.user.id, id, 'reschedule', { availabilityId }));
}));

// GET /api/doctor/availability?from=YYYY-MM-DD&days=30
router.get('/availability', route(async (req, res) => {
  const today = await doctors.todayOnServer(pool);
  const from = req.query.from ? v.validDate(req.query.from) : today;
  const days = req.query.days ? Number(req.query.days) : 30;
  if (!from) return badRequest(res, { from: 'Enter a valid date.' }, 'Invalid request.');
  if (!Number.isInteger(days) || days < 1 || days > 180) return badRequest(res, { days: 'Days must be 1-180.' }, 'Invalid request.');
  const to = v.addDays(from, days - 1);
  res.json({ from, to, slots: await doctors.listAvailability(pool, req.user.id, from, to) });
}));

// POST /api/doctor/availability  { date, startTime, endTime, slotMinutes? }
router.post('/availability', route(async (req, res) => {
  const { errors, value } = v.validateAvailability(req.body, await doctors.todayOnServer(pool));
  if (Object.keys(errors).length) return badRequest(res, errors);
  res.status(201).json(await doctors.createSlots(pool, req.user.id, value));
}));

// PUT /api/doctor/availability/:id  { date, startTime, endTime }   (free slots without history only)
router.put('/availability/:id', route(async (req, res) => {
  const id = idParam(req);
  if (!id) return notFound(res, 'Time slot');
  const { errors, value } = v.validateSlotUpdate(req.body, await doctors.todayOnServer(pool));
  if (Object.keys(errors).length) return badRequest(res, errors);
  res.json(await doctors.updateSlot(pool, req.user.id, id, value));
}));

// DELETE /api/doctor/availability/:id   (free slots without history only)
router.delete('/availability/:id', route(async (req, res) => {
  const id = idParam(req);
  if (!id) return notFound(res, 'Time slot');
  res.json(await doctors.deleteSlot(pool, req.user.id, id));
}));

module.exports = router;
