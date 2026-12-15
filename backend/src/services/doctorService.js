// Doctor profile, dashboard summary and availability. Every query is limited to the
// logged-in doctor's own rows (doctor_id / user_id = ?). All SQL is parameterized.
const rules = require('./appointmentRules');
const notifications = require('./notificationService');

class HttpError extends Error {
  constructor(status, message, errors) { super(message); this.status = status; this.errors = errors; }
}

// TIMESTAMP(slot_date, start_time) compared with NOW() uses the database clock everywhere,
// so the backend and MySQL never disagree about what is "past".
const SLOT_START = 'TIMESTAMP(a.slot_date, a.start_time)';

async function getProfile(db, doctorId) {
  const [rows] = await db.query(
    `SELECT d.user_id AS id, u.email, d.full_name AS fullName, d.phone, d.specialty_id AS specialtyId,
            s.name AS specialtyName, d.qualifications, d.license_number AS licenseNumber,
            d.experience_years AS experienceYears, d.bio, d.verification_status AS verificationStatus,
            d.verified_at AS verifiedAt
       FROM doctor_profiles d
       JOIN users u ON u.id = d.user_id
       JOIN specialties s ON s.id = d.specialty_id
      WHERE d.user_id = ?`,
    [doctorId]
  );
  if (!rows[0]) return null;
  const p = rows[0];
  return { ...p, consultationMode: 'virtual', permissions: rules.doctorPermissions(p.verificationStatus) };
}

// Profile update. Verification fields are never written here. Specialty and licence number
// can only change while the account is unverified or rejected (an admin verified the old values).
async function updateProfile(db, doctorId, value) {
  const current = await getProfile(db, doctorId);
  if (!current) throw new HttpError(404, 'Doctor profile not found.');
  const perms = current.permissions;
  const errors = {};
  if (!perms.canEditSpecialtyAndLicense) {
    if (value.specialtyId !== current.specialtyId) errors.specialtyId = 'Your specialty was verified and can only be changed by an administrator.';
    if ((value.licenseNumber || null) !== (current.licenseNumber || null)) errors.licenseNumber = 'Your licence number was verified and can only be changed by an administrator.';
  }
  if (Object.keys(errors).length) throw new HttpError(403, 'Some fields can only be changed by an administrator.', errors);

  const [sp] = await db.query('SELECT id FROM specialties WHERE id = ?', [value.specialtyId]);
  if (!sp.length) throw new HttpError(400, 'Please fix the highlighted fields.', { specialtyId: 'Select a valid specialty.' });

  await db.query(
    `UPDATE doctor_profiles
        SET full_name = ?, phone = ?, specialty_id = ?, qualifications = ?, license_number = ?,
            experience_years = ?, bio = ?
      WHERE user_id = ?`,
    [value.fullName, value.phone, value.specialtyId, value.qualifications, value.licenseNumber,
     value.experienceYears, value.bio, doctorId]
  );
  return getProfile(db, doctorId);
}

const APPT_LIST_SQL = `
  SELECT ap.id, ap.status, ap.mode, ap.reason, ap.created_at AS createdAt,
         a.slot_date AS slotDate, a.start_time AS startTime, a.end_time AS endTime,
         p.full_name AS patientName, ap.submission_id AS submissionId,
         (${SLOT_START} <= NOW()) AS isPast
    FROM appointments ap
    JOIN doctor_availability a ON a.id = ap.availability_id
    JOIN patient_profiles p ON p.user_id = ap.patient_id`;

const shapeRow = (r) => ({ ...r, isPast: Boolean(Number(r.isPast)), hasAssessment: r.submissionId !== null && r.submissionId !== undefined });

async function getDashboard(db, doctorId) {
  const profile = await getProfile(db, doctorId);
  if (!profile) throw new HttpError(404, 'Doctor profile not found.');
  const [[c]] = await db.query(
    `SELECT COUNT(*) AS total,
            SUM(ap.status = 'Requested') AS requested,
            SUM(ap.status = 'Scheduled' AND ${SLOT_START} > NOW()) AS upcoming,
            SUM(ap.status = 'Scheduled' AND ${SLOT_START} <= NOW()) AS awaitingCompletion,
            SUM(ap.status = 'Completed') AS completed,
            SUM(ap.status = 'Cancelled') AS cancelled,
            SUM(ap.status = 'Rescheduled') AS rescheduled
       FROM appointments ap
       JOIN doctor_availability a ON a.id = ap.availability_id
      WHERE ap.doctor_id = ?`,
    [doctorId]
  );
  const counts = Object.fromEntries(Object.entries(c).map(([k, v]) => [k, Number(v) || 0]));
  const [[slots]] = await db.query(
    `SELECT COUNT(*) AS n FROM doctor_availability a
       LEFT JOIN appointments ap ON ap.active_slot_id = a.id
      WHERE a.doctor_id = ? AND ap.id IS NULL AND ${SLOT_START} > NOW()`,
    [doctorId]
  );
  const [upcoming] = await db.query(
    `${APPT_LIST_SQL} WHERE ap.doctor_id = ? AND ap.status = 'Scheduled' AND ${SLOT_START} > NOW()
      ORDER BY a.slot_date, a.start_time LIMIT 5`,
    [doctorId]
  );
  const [requests] = await db.query(
    `${APPT_LIST_SQL} WHERE ap.doctor_id = ? AND ap.status = 'Requested'
      ORDER BY a.slot_date, a.start_time LIMIT 5`,
    [doctorId]
  );
  const notes = await notifications.listForUser(db, doctorId, 5);
  return {
    profile,
    counts: { ...counts, openSlots: Number(slots.n) || 0 },
    upcoming: upcoming.map(shapeRow),
    pendingRequests: requests.map(shapeRow),
    notifications: notes.notifications,
    unreadNotifications: notes.unreadCount,
  };
}

// ---------------------------------------------------------------- availability

async function todayOnServer(db) {
  const [[r]] = await db.query('SELECT CURDATE() AS today');
  return String(r.today).slice(0, 10);
}

async function listAvailability(db, doctorId, from, to) {
  const [rows] = await db.query(
    `SELECT a.id, a.slot_date AS slotDate, a.start_time AS startTime, a.end_time AS endTime,
            ap.id AS appointmentId, ap.status AS appointmentStatus, p.full_name AS patientName,
            (${SLOT_START} <= NOW()) AS isPast,
            (SELECT COUNT(*) FROM appointments h WHERE h.availability_id = a.id) AS historyCount
       FROM doctor_availability a
       LEFT JOIN appointments ap ON ap.active_slot_id = a.id
       LEFT JOIN patient_profiles p ON p.user_id = ap.patient_id
      WHERE a.doctor_id = ? AND a.slot_date BETWEEN ? AND ?
      ORDER BY a.slot_date, a.start_time
      LIMIT 500`,
    [doctorId, from, to]
  );
  return rows.map((r) => {
    const isPast = Boolean(Number(r.isPast));
    const historyCount = Number(r.historyCount) || 0;
    let state = 'free';
    if (r.appointmentStatus === 'Requested') state = 'requested';
    else if (r.appointmentStatus === 'Scheduled') state = 'booked';
    else if (isPast) state = 'past';
    return {
      id: r.id, slotDate: r.slotDate, startTime: r.startTime, endTime: r.endTime, state, isPast,
      appointmentId: r.appointmentId || null, patientName: r.appointmentId ? r.patientName : null,
      // A slot that was ever used by an appointment keeps its time so history stays correct.
      editable: !isPast && historyCount === 0,
    };
  });
}

// Overlap = new start < existing end AND new end > existing start (same doctor, same date).
async function findOverlap(conn, doctorId, date, startTime, endTime, excludeId = null) {
  const [rows] = await conn.query(
    `SELECT id, start_time AS startTime, end_time AS endTime FROM doctor_availability
      WHERE doctor_id = ? AND slot_date = ? AND start_time < ? AND end_time > ?
        AND (? IS NULL OR id <> ?)
      LIMIT 1`,
    [doctorId, date, endTime, startTime, excludeId, excludeId]
  );
  return rows[0] || null;
}

async function assertFuture(conn, date, startTime) {
  const [[r]] = await conn.query('SELECT (TIMESTAMP(?, ?) > NOW()) AS ok', [date, startTime]);
  if (!Number(r.ok)) throw new HttpError(400, 'Please fix the highlighted fields.', { startTime: 'This time is in the past.' });
}

async function withTransaction(db, fn) {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
}

// Lock the doctor's profile row so two requests from the same doctor cannot create
// overlapping slots at the same moment.
async function lockDoctor(conn, doctorId) {
  const [rows] = await conn.query('SELECT verification_status AS status FROM doctor_profiles WHERE user_id = ? FOR UPDATE', [doctorId]);
  if (!rows[0]) throw new HttpError(404, 'Doctor profile not found.');
  return rows[0].status;
}

async function createSlots(db, doctorId, value) {
  return withTransaction(db, async (conn) => {
    const status = await lockDoctor(conn, doctorId);
    if (!rules.doctorPermissions(status).canPublishSlots) throw new HttpError(403, 'Your account was not approved, so you cannot publish time slots. Please contact an administrator.');
    await assertFuture(conn, value.date, value.slots[0].startTime);
    for (const s of value.slots) {
      const clash = await findOverlap(conn, doctorId, value.date, s.startTime, s.endTime);
      if (clash) {
        throw new HttpError(409, `This overlaps your existing slot ${clash.startTime.slice(0, 5)}-${clash.endTime.slice(0, 5)} on ${value.date}.`, { startTime: 'Overlaps an existing slot.' });
      }
    }
    const ids = [];
    for (const s of value.slots) {
      const [r] = await conn.query(
        'INSERT INTO doctor_availability (doctor_id, slot_date, start_time, end_time) VALUES (?, ?, ?, ?)',
        [doctorId, value.date, s.startTime, s.endTime]
      );
      ids.push(r.insertId);
    }
    return { created: ids.length, ids, visibleToPatients: rules.doctorPermissions(status).visibleToPatients };
  });
}

async function loadOwnSlotForChange(conn, doctorId, slotId) {
  const [rows] = await conn.query(
    `SELECT a.id, (${SLOT_START} <= NOW()) AS isPast,
            (SELECT COUNT(*) FROM appointments h WHERE h.availability_id = a.id) AS historyCount
       FROM doctor_availability a WHERE a.id = ? AND a.doctor_id = ? FOR UPDATE`,
    [slotId, doctorId]
  );
  // Another doctor's slot looks exactly like a missing one (no information leak).
  if (!rows[0]) throw new HttpError(404, 'Time slot not found.');
  if (Number(rows[0].historyCount) > 0) throw new HttpError(409, 'This slot has an appointment (or appointment history) and cannot be changed. Cancel or reschedule the appointment instead.');
  if (Number(rows[0].isPast)) throw new HttpError(409, 'Past slots cannot be changed.');
}

async function updateSlot(db, doctorId, slotId, value) {
  return withTransaction(db, async (conn) => {
    const status = await lockDoctor(conn, doctorId);
    if (!rules.doctorPermissions(status).canPublishSlots) throw new HttpError(403, 'Your account was not approved, so you cannot change time slots.');
    await loadOwnSlotForChange(conn, doctorId, slotId);
    await assertFuture(conn, value.date, value.startTime);
    const clash = await findOverlap(conn, doctorId, value.date, value.startTime, value.endTime, slotId);
    if (clash) throw new HttpError(409, `This overlaps your existing slot ${clash.startTime.slice(0, 5)}-${clash.endTime.slice(0, 5)}.`, { startTime: 'Overlaps an existing slot.' });
    await conn.query(
      'UPDATE doctor_availability SET slot_date = ?, start_time = ?, end_time = ? WHERE id = ? AND doctor_id = ?',
      [value.date, value.startTime, value.endTime, slotId, doctorId]
    );
    return { id: slotId };
  });
}

async function deleteSlot(db, doctorId, slotId) {
  return withTransaction(db, async (conn) => {
    await lockDoctor(conn, doctorId);
    await loadOwnSlotForChange(conn, doctorId, slotId);
    await conn.query('DELETE FROM doctor_availability WHERE id = ? AND doctor_id = ?', [slotId, doctorId]);
    return { id: slotId };
  });
}

module.exports = {
  HttpError, SLOT_START, getProfile, updateProfile, getDashboard, listAvailability, createSlots,
  updateSlot, deleteSlot, todayOnServer, withTransaction,
};
