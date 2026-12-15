// /api/admin/*  - administrators only (no public admin sign-up; admins come from the seed/script).
// Overview, user accounts, doctor verification, appointments (no medical details), and the
// medicine / vendor / price catalogue. Support requests use /api/support with the admin role.
const express = require('express');
const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const env = require('../config/env');
const { authenticate, requireRole } = require('../middleware/auth');
const { route, badRequest } = require('../utils/route');
const { positiveInt, validDate } = require('../utils/doctorValidators');
const { validatePassword, validateName, normalizeEmail, EMAIL_RE } = require('../utils/validators');
const notifications = require('../services/notificationService');
const session = require('../services/sessionService');
const { withTransaction, HttpError } = require('../services/doctorService');

const router = express.Router();
router.use(authenticate, requireRole('admin'));

const n = (v) => Number(v) || 0;
const ROLES = ['patient', 'doctor', 'support_agent', 'admin'];

// GET /api/admin/overview
router.get('/overview', route(async (req, res) => {
  const [roles] = await pool.query('SELECT role, COUNT(*) AS total, SUM(is_active = 1) AS active, SUM(email_verified_at IS NULL) AS unverifiedEmail FROM users GROUP BY role');
  const [docs] = await pool.query('SELECT verification_status AS status, COUNT(*) AS n FROM doctor_profiles GROUP BY verification_status');
  const [appts] = await pool.query('SELECT status, COUNT(*) AS n FROM appointments GROUP BY status');
  const [[sup]] = await pool.query("SELECT SUM(status IN ('New','Assigned','In Progress','Escalated')) AS open, SUM(status = 'New') AS unassigned, COUNT(*) AS total FROM support_requests");
  const [[cat]] = await pool.query(
    `SELECT (SELECT COUNT(*) FROM medicines) AS medicines, (SELECT COUNT(*) FROM vendors) AS vendors,
            (SELECT COUNT(*) FROM medicine_prices) AS prices,
            (SELECT COUNT(*) FROM medicine_prices WHERE last_updated < DATE_SUB(CURDATE(), INTERVAL ? DAY)) AS stalePrices`,
    [env.priceStaleDays]
  );
  res.json({
    overview: {
      users: Object.fromEntries(ROLES.map((r) => {
        const row = roles.find((x) => x.role === r) || {};
        return [r, { total: n(row.total), active: n(row.active), unverifiedEmail: n(row.unverifiedEmail) }];
      })),
      doctors: Object.fromEntries(['verified', 'demo', 'unverified', 'rejected'].map((s) => [s, n((docs.find((x) => x.status === s) || {}).n)])),
      appointments: Object.fromEntries(['Requested', 'Scheduled', 'Completed', 'Cancelled', 'Rescheduled'].map((s) => [s, n((appts.find((x) => x.status === s) || {}).n)])),
      support: { open: n(sup.open), unassigned: n(sup.unassigned), total: n(sup.total) },
      catalogue: { medicines: n(cat.medicines), vendors: n(cat.vendors), prices: n(cat.prices), stalePrices: n(cat.stalePrices), staleAfterDays: env.priceStaleDays },
    },
  });
}));

// GET /api/admin/users?role=&q=&status=active|inactive
router.get('/users', route(async (req, res) => {
  const where = [];
  const params = [];
  if (req.query.role) {
    if (!ROLES.includes(req.query.role)) return badRequest(res, { role: 'Unknown role.' }, 'Invalid request.');
    where.push('u.role = ?'); params.push(req.query.role);
  }
  if (req.query.status === 'active') where.push('u.is_active = 1');
  if (req.query.status === 'inactive') where.push('u.is_active = 0');
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
  if (q) {
    where.push('(u.email LIKE ? OR COALESCE(p.full_name, d.full_name, u.display_name) LIKE ?)');
    params.push(`%${q}%`, `%${q}%`);
  }
  const [rows] = await pool.query(
    `SELECT u.id, u.email, u.role, u.is_active AS isActive, u.email_verified_at AS emailVerifiedAt, u.created_at AS createdAt,
            COALESCE(p.full_name, d.full_name, u.display_name) AS fullName,
            COALESCE(p.phone, d.phone) AS phone, d.verification_status AS doctorStatus
       FROM users u
       LEFT JOIN patient_profiles p ON p.user_id = u.id
       LEFT JOIN doctor_profiles d ON d.user_id = u.id
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY u.created_at DESC, u.id DESC LIMIT 300`,
    params
  );
  res.json({ users: rows.map((r) => ({ ...r, isActive: Boolean(Number(r.isActive)), emailVerified: Boolean(r.emailVerifiedAt) })) });
}));

// POST /api/admin/users/:id/status  { isActive: true|false }
router.post('/users/:id/status', route(async (req, res) => {
  const id = positiveInt(req.params.id);
  const isActive = req.body && req.body.isActive;
  if (!id) return res.status(404).json({ message: 'User not found.' });
  if (typeof isActive !== 'boolean') return badRequest(res, { isActive: 'Choose active or inactive.' });
  if (id === req.user.id) return res.status(409).json({ message: 'You cannot change your own account status.' });
  await withTransaction(pool, async (conn) => {
    const [[u]] = await conn.query('SELECT id, role, is_active AS isActive FROM users WHERE id = ? FOR UPDATE', [id]);
    if (!u) throw new HttpError(404, 'User not found.');
    if (!isActive && u.role === 'admin') {
      const [[c]] = await conn.query("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND is_active = 1 AND id <> ?", [id]);
      if (!n(c.n)) throw new HttpError(409, 'At least one active administrator must remain.');
    }
    await conn.query('UPDATE users SET is_active = ? WHERE id = ?', [isActive ? 1 : 0, id]);
    if (!isActive) await session.revokeAllForUser(conn, id); // ends their sessions at once
  });
  res.json({ id, isActive });
}));

// POST /api/admin/staff  { fullName, email, password }   creates a support agent account.
// The agent verifies their email with a code at first login.
router.post('/staff', route(async (req, res) => {
  const b = req.body || {};
  const errors = {};
  const nameErr = validateName(b.fullName);
  if (nameErr) errors.fullName = nameErr;
  const email = normalizeEmail(b.email);
  if (!EMAIL_RE.test(email) || email.length > 255) errors.email = 'Enter a valid email address.';
  const pwErr = validatePassword(b.password);
  if (pwErr) errors.password = pwErr;
  if (Object.keys(errors).length) return badRequest(res, errors);
  try {
    const hash = await bcrypt.hash(b.password, 10);
    const [r] = await pool.query("INSERT INTO users (email, password_hash, role, display_name) VALUES (?, ?, 'support_agent', ?)", [email, hash, b.fullName.trim()]);
    res.status(201).json({ user: { id: r.insertId, email, role: 'support_agent', fullName: b.fullName.trim(), isActive: true, emailVerified: false } });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ message: 'An account with this email already exists.', errors: { email: 'This email is already registered.' } });
    throw err;
  }
}));

// GET /api/admin/doctors?status=
router.get('/doctors', route(async (req, res) => {
  const status = req.query.status;
  if (status && !['verified', 'demo', 'unverified', 'rejected'].includes(status)) return badRequest(res, { status: 'Unknown status.' }, 'Invalid request.');
  const [rows] = await pool.query(
    `SELECT d.user_id AS id, d.full_name AS fullName, u.email, d.phone, s.name AS specialtyName, d.qualifications,
            d.license_number AS licenseNumber, d.experience_years AS experienceYears, d.verification_status AS verificationStatus,
            d.verified_at AS verifiedAt, u.is_active AS isActive, u.created_at AS createdAt
       FROM doctor_profiles d JOIN users u ON u.id = d.user_id JOIN specialties s ON s.id = d.specialty_id
      ${status ? 'WHERE d.verification_status = ?' : ''}
      ORDER BY d.verification_status = 'unverified' DESC, u.created_at DESC LIMIT 300`,
    status ? [status] : []
  );
  res.json({ doctors: rows.map((r) => ({ ...r, isActive: Boolean(Number(r.isActive)) })) });
}));

// POST /api/admin/doctors/:id/verification  { status: 'verified' | 'rejected' }
router.post('/doctors/:id/verification', route(async (req, res) => {
  const id = positiveInt(req.params.id);
  const status = req.body && req.body.status;
  if (!id) return res.status(404).json({ message: 'Doctor not found.' });
  if (!['verified', 'rejected'].includes(status)) return badRequest(res, { status: 'Choose verified or rejected.' });
  await withTransaction(pool, async (conn) => {
    const [[d]] = await conn.query('SELECT user_id AS id, verification_status AS status FROM doctor_profiles WHERE user_id = ? FOR UPDATE', [id]);
    if (!d) throw new HttpError(404, 'Doctor not found.');
    if (d.status === 'demo') throw new HttpError(409, 'Demo accounts are sample data and keep their DEMO status.');
    await conn.query(
      'UPDATE doctor_profiles SET verification_status = ?, verified_at = IF(? = \'verified\', NOW(), NULL), verified_by = ? WHERE user_id = ?',
      [status, status, req.user.id, id]
    );
    await notifications.notify(conn, id, 'doctor_verification', status === 'verified'
      ? 'An administrator verified your account. Patients can now find you and book your free time slots.'
      : 'An administrator could not approve your account. Please check your licence number and specialty in your profile, or contact support.', '/doctor/profile');
  });
  res.json({ id, verificationStatus: status });
}));

// GET /api/admin/appointments?status=   (who/when/status only - no assessments or patient notes)
router.get('/appointments', route(async (req, res) => {
  const status = req.query.status;
  if (status && !['Requested', 'Scheduled', 'Completed', 'Cancelled', 'Rescheduled'].includes(status)) return badRequest(res, { status: 'Unknown status.' }, 'Invalid request.');
  const [rows] = await pool.query(
    `SELECT ap.id, ap.status, ap.mode, ap.created_at AS createdAt, a.slot_date AS slotDate, a.start_time AS startTime, a.end_time AS endTime,
            p.full_name AS patientName, d.full_name AS doctorName, s.name AS specialtyName, ap.cancellation_reason AS cancellationReason
       FROM appointments ap
       JOIN doctor_availability a ON a.id = ap.availability_id
       JOIN patient_profiles p ON p.user_id = ap.patient_id
       JOIN doctor_profiles d ON d.user_id = ap.doctor_id
       JOIN specialties s ON s.id = d.specialty_id
      ${status ? 'WHERE ap.status = ?' : ''}
      ORDER BY a.slot_date DESC, a.start_time DESC LIMIT 300`,
    status ? [status] : []
  );
  res.json({ appointments: rows });
}));

// ------------------------------------------------------------------ medicine catalogue

const MED_FIELDS = [
  ['genericName', 'generic_name', 150, true], ['brandName', 'brand_name', 150, false], ['category', 'category', 100, false],
  ['strength', 'strength', 50, false], ['dosageForm', 'dosage_form', 50, false], ['packSize', 'pack_size', 50, false],
  ['manufacturer', 'manufacturer', 150, false],
];

function validateMedicine(b = {}) {
  const errors = {};
  const v = {};
  for (const [key, , max, required] of MED_FIELDS) {
    const val = typeof b[key] === 'string' ? b[key].trim() : '';
    if (!val) { if (required) errors[key] = 'This field is required.'; v[key] = null; continue; }
    if (val.length > max) errors[key] = `Must be at most ${max} characters.`;
    v[key] = val;
  }
  if (b.packQuantity === undefined || b.packQuantity === null || b.packQuantity === '') v.packQuantity = null;
  else {
    const q = Number(b.packQuantity);
    if (!Number.isInteger(q) || q < 1 || q > 10000) errors.packQuantity = 'Enter a whole number (1-10000).';
    else v.packQuantity = q;
  }
  v.prescriptionRequired = b.prescriptionRequired === true || b.prescriptionRequired === 1 || b.prescriptionRequired === '1';
  return { errors, value: v };
}

const MED_SELECT = `SELECT m.id, m.generic_name AS genericName, m.brand_name AS brandName, m.category, m.strength,
  m.dosage_form AS dosageForm, m.pack_size AS packSize, m.pack_quantity AS packQuantity, m.manufacturer,
  m.prescription_required AS prescriptionRequired,
  (SELECT COUNT(*) FROM medicine_prices mp WHERE mp.medicine_id = m.id) AS priceCount FROM medicines m`;
const shapeMed = (r) => ({ ...r, prescriptionRequired: Boolean(Number(r.prescriptionRequired)), priceCount: n(r.priceCount) });

router.get('/medicines', route(async (req, res) => {
  const [rows] = await pool.query(`${MED_SELECT} ORDER BY m.generic_name, m.brand_name, m.strength LIMIT 1000`);
  res.json({ medicines: rows.map(shapeMed) });
}));

router.post('/medicines', route(async (req, res) => {
  const { errors, value: v } = validateMedicine(req.body);
  if (Object.keys(errors).length) return badRequest(res, errors);
  const [r] = await pool.query(
    `INSERT INTO medicines (generic_name, brand_name, category, strength, dosage_form, pack_size, pack_quantity, manufacturer, prescription_required)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [v.genericName, v.brandName, v.category, v.strength, v.dosageForm, v.packSize, v.packQuantity, v.manufacturer, v.prescriptionRequired ? 1 : 0]
  );
  const [[m]] = await pool.query(`${MED_SELECT} WHERE m.id = ?`, [r.insertId]);
  res.status(201).json({ medicine: shapeMed(m) });
}));

router.put('/medicines/:id', route(async (req, res) => {
  const id = positiveInt(req.params.id);
  const { errors, value: v } = validateMedicine(req.body);
  if (Object.keys(errors).length) return badRequest(res, errors);
  const [r] = await pool.query(
    `UPDATE medicines SET generic_name = ?, brand_name = ?, category = ?, strength = ?, dosage_form = ?, pack_size = ?,
            pack_quantity = ?, manufacturer = ?, prescription_required = ? WHERE id = ?`,
    [v.genericName, v.brandName, v.category, v.strength, v.dosageForm, v.packSize, v.packQuantity, v.manufacturer, v.prescriptionRequired ? 1 : 0, id]
  );
  if (!r.affectedRows) return res.status(404).json({ message: 'Medicine not found.' });
  const [[m]] = await pool.query(`${MED_SELECT} WHERE m.id = ?`, [id]);
  res.json({ medicine: shapeMed(m) });
}));

function validateVendor(b = {}) {
  const errors = {};
  const v = {};
  for (const [key, max, required] of [['name', 150, true], ['contactInfo', 255, false], ['website', 255, false], ['deliveryInfo', 255, false]]) {
    const val = typeof b[key] === 'string' ? b[key].trim() : '';
    if (!val) { if (required) errors[key] = 'This field is required.'; v[key] = null; continue; }
    if (val.length > max) errors[key] = `Must be at most ${max} characters.`;
    v[key] = val;
  }
  if (v.website && !/^https?:\/\/[^\s]+$/i.test(v.website)) errors.website = 'Enter a full web address starting with https://';
  return { errors, value: v };
}

router.get('/vendors', route(async (req, res) => {
  const [rows] = await pool.query(
    `SELECT v.id, v.name, v.contact_info AS contactInfo, v.website, v.delivery_info AS deliveryInfo,
            (SELECT COUNT(*) FROM medicine_prices mp WHERE mp.vendor_id = v.id) AS priceCount
       FROM vendors v ORDER BY v.name`
  );
  res.json({ vendors: rows.map((r) => ({ ...r, priceCount: n(r.priceCount) })) });
}));

router.post('/vendors', route(async (req, res) => {
  const { errors, value: v } = validateVendor(req.body);
  if (Object.keys(errors).length) return badRequest(res, errors);
  const [r] = await pool.query('INSERT INTO vendors (name, contact_info, website, delivery_info) VALUES (?, ?, ?, ?)', [v.name, v.contactInfo, v.website, v.deliveryInfo]);
  res.status(201).json({ vendor: { id: r.insertId, ...v, priceCount: 0 } });
}));

router.put('/vendors/:id', route(async (req, res) => {
  const id = positiveInt(req.params.id);
  const { errors, value: v } = validateVendor(req.body);
  if (Object.keys(errors).length) return badRequest(res, errors);
  const [r] = await pool.query('UPDATE vendors SET name = ?, contact_info = ?, website = ?, delivery_info = ? WHERE id = ?', [v.name, v.contactInfo, v.website, v.deliveryInfo, id]);
  if (!r.affectedRows) return res.status(404).json({ message: 'Vendor not found.' });
  res.json({ vendor: { id, ...v } });
}));

// PUT /api/admin/medicines/:id/prices/:vendorId  { listedPrice, availability, deliveryCharge, lastUpdated? }
// Creates or updates this vendor's price for the medicine (marked as vendor-provided data).
router.put('/medicines/:id/prices/:vendorId', route(async (req, res) => {
  const medicineId = positiveInt(req.params.id);
  const vendorId = positiveInt(req.params.vendorId);
  const b = req.body || {};
  const errors = {};
  const money = (key) => {
    if (b[key] === undefined || b[key] === null || b[key] === '') return null;
    const x = Number(b[key]);
    if (!Number.isFinite(x) || x < 0 || x > 9999999) { errors[key] = 'Enter an amount of 0 or more.'; return null; }
    return Math.round(x * 100) / 100;
  };
  const listedPrice = money('listedPrice');
  const deliveryCharge = money('deliveryCharge');
  const availability = b.availability || 'unknown';
  if (!['in_stock', 'out_of_stock', 'unknown'].includes(availability)) errors.availability = 'Choose an availability.';
  const lastUpdated = b.lastUpdated ? validDate(b.lastUpdated) : null;
  if (b.lastUpdated && !lastUpdated) errors.lastUpdated = 'Enter a valid date.';
  if (Object.keys(errors).length) return badRequest(res, errors);
  const [[m]] = await pool.query('SELECT id FROM medicines WHERE id = ?', [medicineId]);
  const [[v]] = await pool.query('SELECT id FROM vendors WHERE id = ?', [vendorId]);
  if (!m || !v) return res.status(404).json({ message: 'Medicine or vendor not found.' });
  const [[exists]] = await pool.query('SELECT id FROM medicine_prices WHERE medicine_id = ? AND vendor_id = ?', [medicineId, vendorId]);
  if (exists) {
    await pool.query(
      `UPDATE medicine_prices SET listed_price = ?, availability = ?, delivery_charge = ?, data_source = 'vendor_provided',
              last_updated = COALESCE(?, CURDATE()) WHERE id = ?`,
      [listedPrice, availability, deliveryCharge, lastUpdated, exists.id]
    );
  } else {
    await pool.query(
      `INSERT INTO medicine_prices (medicine_id, vendor_id, listed_price, availability, delivery_charge, data_source, last_updated)
       VALUES (?, ?, ?, ?, ?, 'vendor_provided', COALESCE(?, CURDATE()))`,
      [medicineId, vendorId, listedPrice, availability, deliveryCharge, lastUpdated]
    );
  }
  res.json({ medicineId, vendorId, listedPrice, availability, deliveryCharge });
}));

// DELETE /api/admin/medicines/:id/prices/:vendorId   removes one vendor's listing for the medicine
router.delete('/medicines/:id/prices/:vendorId', route(async (req, res) => {
  const [r] = await pool.query('DELETE FROM medicine_prices WHERE medicine_id = ? AND vendor_id = ?', [positiveInt(req.params.id), positiveInt(req.params.vendorId)]);
  if (!r.affectedRows) return res.status(404).json({ message: 'Price not found.' });
  res.json({ deleted: true });
}));

module.exports = router;
