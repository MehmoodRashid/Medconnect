// /api/support/*
//   Patients:        create, list and read their OWN requests, and reply.
//   Support agents
//   and admins:      the queue, any request (no medical data), reply, assign, status, escalate.
const express = require('express');
const pool = require('../config/db');
const { authenticate, requireRole } = require('../middleware/auth');
const { route, badRequest } = require('../utils/route');
const { positiveInt } = require('../utils/doctorValidators');
const support = require('../services/supportService');

const router = express.Router();
router.use(authenticate);

const STAFF = ['support_agent', 'admin'];
const scopeOf = (req) => ({ role: req.user.role, userId: req.user.id });

function text(body, key, { min, max, required = true }) {
  const v = body && typeof body[key] === 'string' ? body[key].trim() : '';
  if (!v) return required ? { error: 'This field is required.' } : { value: null };
  if (v.length < min || v.length > max) return { error: `Must be ${min}-${max} characters.` };
  return { value: v };
}

// POST /api/support/requests  { category, description, appointmentId? }   (patients)
router.post('/requests', requireRole('patient'), route(async (req, res) => {
  const errors = {};
  const category = req.body && req.body.category;
  if (!support.CATEGORIES.includes(category)) errors.category = 'Choose what you need help with.';
  const d = text(req.body, 'description', { min: 10, max: 2000 });
  if (d.error) errors.description = d.error;
  let appointmentId = null;
  if (req.body && req.body.appointmentId !== undefined && req.body.appointmentId !== null && req.body.appointmentId !== '') {
    appointmentId = positiveInt(req.body.appointmentId);
    if (!appointmentId) errors.appointmentId = 'Invalid appointment.';
  }
  if (Object.keys(errors).length) return badRequest(res, errors);
  const id = await support.create(pool, req.user.id, { category, description: d.value, appointmentId });
  res.status(201).json({ request: await support.get(pool, id, scopeOf(req)) });
}));

// GET /api/support/requests   patients: own requests; staff: ?view=open|new|mine|escalated|closed|all
router.get('/requests', requireRole('patient', ...STAFF), route(async (req, res) => {
  if (req.user.role === 'patient') return res.json({ requests: await support.listForPatient(pool, req.user.id) });
  const view = req.query.view || 'open';
  if (!Object.prototype.hasOwnProperty.call(support.VIEWS, view)) return badRequest(res, { view: 'Unknown view.' }, 'Invalid request.');
  res.json({ requests: await support.listForStaff(pool, req.user.id, view) });
}));

// GET /api/support/requests/:id   (patients: own only -> 404 otherwise)
router.get('/requests/:id', requireRole('patient', ...STAFF), route(async (req, res) => {
  const id = positiveInt(req.params.id);
  const request = id && await support.get(pool, id, scopeOf(req));
  if (!request) return res.status(404).json({ message: 'Support request not found.' });
  res.json({ request });
}));

// POST /api/support/requests/:id/messages  { message }
router.post('/requests/:id/messages', requireRole('patient', ...STAFF), route(async (req, res) => {
  const id = positiveInt(req.params.id);
  if (!id) return res.status(404).json({ message: 'Support request not found.' });
  const m = text(req.body, 'message', { min: 1, max: 2000 });
  if (m.error) return badRequest(res, { message: m.error });
  await support.addMessage(pool, id, scopeOf(req), m.value);
  res.status(201).json({ request: await support.get(pool, id, scopeOf(req)) });
}));

// POST /api/support/requests/:id/assign  { agentId? }   agents take it themselves; admins pick an agent
router.post('/requests/:id/assign', requireRole(...STAFF), route(async (req, res) => {
  const id = positiveInt(req.params.id);
  if (!id) return res.status(404).json({ message: 'Support request not found.' });
  const agentId = req.user.role === 'support_agent' ? req.user.id : positiveInt(req.body && req.body.agentId);
  if (!agentId) return badRequest(res, { agentId: 'Choose a support agent.' });
  await support.assign(pool, id, scopeOf(req), agentId);
  res.json({ request: await support.get(pool, id, scopeOf(req)) });
}));

// POST /api/support/requests/:id/status  { status }
router.post('/requests/:id/status', requireRole(...STAFF), route(async (req, res) => {
  const id = positiveInt(req.params.id);
  if (!id) return res.status(404).json({ message: 'Support request not found.' });
  const status = req.body && req.body.status;
  if (!support.STATUSES.includes(status) || status === 'Escalated') return badRequest(res, { status: 'Choose a valid status (use "escalate" to involve a doctor).' });
  await support.setStatus(pool, id, scopeOf(req), status);
  res.json({ request: await support.get(pool, id, scopeOf(req)) });
}));

// POST /api/support/requests/:id/escalate  { doctorId, note? }
router.post('/requests/:id/escalate', requireRole(...STAFF), route(async (req, res) => {
  const id = positiveInt(req.params.id);
  if (!id) return res.status(404).json({ message: 'Support request not found.' });
  const doctorId = positiveInt(req.body && req.body.doctorId);
  if (!doctorId) return badRequest(res, { doctorId: 'Choose a doctor.' });
  const note = text(req.body, 'note', { min: 3, max: 300, required: false });
  if (note.error) return badRequest(res, { note: note.error });
  await support.escalate(pool, id, scopeOf(req), doctorId, note.value);
  res.json({ request: await support.get(pool, id, scopeOf(req)) });
}));

// GET /api/support/doctors   active verified/demo doctors for escalation (names + specialty only)
router.get('/doctors', requireRole(...STAFF), route(async (req, res) => {
  const [rows] = await pool.query(
    `SELECT d.user_id AS id, d.full_name AS fullName, s.name AS specialtyName, d.verification_status AS verificationStatus
       FROM doctor_profiles d JOIN users u ON u.id = d.user_id JOIN specialties s ON s.id = d.specialty_id
      WHERE u.is_active = 1 AND d.verification_status IN ('verified','demo')
      ORDER BY s.name, d.full_name`
  );
  res.json({ doctors: rows });
}));

// GET /api/support/agents   active agents (admins assign requests)
router.get('/agents', requireRole('admin'), route(async (req, res) => {
  const [rows] = await pool.query("SELECT id, display_name AS name, email FROM users WHERE role = 'support_agent' AND is_active = 1 ORDER BY display_name");
  res.json({ agents: rows });
}));

module.exports = router;
