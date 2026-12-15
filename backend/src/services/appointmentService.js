// Appointments: patient booking + doctor management. Ownership is part of every WHERE clause
// (patient_id = ? or doctor_id = ?). Status changes run in transactions with the appointment
// row locked (FOR UPDATE), and the UPDATE repeats the expected status so two clicks at the same
// moment cannot both succeed. Double booking is ultimately refused by MySQL itself through the
// UNIQUE index on appointments.active_slot_id (schema.sql).
const rules = require('./appointmentRules');
const notifications = require('./notificationService');
const questionnaire = require('./questionnaireService');
const { HttpError, SLOT_START, withTransaction } = require('./doctorService');

const fmt = (date, time) => `${date} ${String(time).slice(0, 5)}`;
// "Dr. Demo Cardio" stays as is; "Ali Khan" becomes "Dr. Ali Khan".
const drName = (name) => (/^dr\.?\s/i.test(name) ? name : `Dr. ${name}`);
const isDup = (err) => err && err.code === 'ER_DUP_ENTRY';
const SLOT_TAKEN = 'This time slot has just been taken. Please choose another one.';

// Same patient may not hold two active appointments at overlapping times.
async function patientConflict(conn, patientId, date, startTime, endTime, excludeAppointmentId = null) {
  const [rows] = await conn.query(
    `SELECT ap.id FROM appointments ap
       JOIN doctor_availability a ON a.id = ap.availability_id
      WHERE ap.patient_id = ? AND ap.status IN ('Requested', 'Scheduled')
        AND a.slot_date = ? AND a.start_time < ? AND a.end_time > ?
        AND (? IS NULL OR ap.id <> ?)
      LIMIT 1`,
    [patientId, date, endTime, startTime, excludeAppointmentId, excludeAppointmentId]
  );
  return rows.length > 0;
}

// A free, future slot of an active, patient-visible doctor (or null).
async function loadBookableSlot(conn, slotId, { lock = false } = {}) {
  const [rows] = await conn.query(
    `SELECT a.id, a.doctor_id AS doctorId, a.slot_date AS slotDate, a.start_time AS startTime, a.end_time AS endTime,
            d.full_name AS doctorName, d.verification_status AS doctorStatus,
            (${SLOT_START} > NOW()) AS isFuture,
            (SELECT ap.id FROM appointments ap WHERE ap.active_slot_id = a.id LIMIT 1) AS takenBy
       FROM doctor_availability a
       JOIN doctor_profiles d ON d.user_id = a.doctor_id
       JOIN users u ON u.id = d.user_id
      WHERE a.id = ? AND u.is_active = 1${lock ? ' FOR UPDATE' : ''}`,
    [slotId]
  );
  const s = rows[0];
  if (!s || !rules.VISIBLE_TO_PATIENTS.includes(s.doctorStatus)) return null;
  return { ...s, isFuture: Boolean(Number(s.isFuture)), takenBy: s.takenBy || null };
}

// ------------------------------------------------------------------ patient side

// Free future slots of one patient-visible doctor (for the booking picker).
async function listOpenSlotsForPatient(db, doctorId) {
  const [doc] = await db.query(
    `SELECT d.user_id AS id, d.full_name AS fullName, d.verification_status AS verificationStatus, s.name AS specialtyName
       FROM doctor_profiles d JOIN users u ON u.id = d.user_id JOIN specialties s ON s.id = d.specialty_id
      WHERE d.user_id = ? AND u.is_active = 1 AND d.verification_status IN (?)`,
    [doctorId, rules.VISIBLE_TO_PATIENTS]
  );
  if (!doc[0]) return null;
  const [slots] = await db.query(
    `SELECT a.id, a.slot_date AS slotDate, a.start_time AS startTime, a.end_time AS endTime
       FROM doctor_availability a
       LEFT JOIN appointments ap ON ap.active_slot_id = a.id
      WHERE a.doctor_id = ? AND ap.id IS NULL AND ${SLOT_START} > NOW()
      ORDER BY a.slot_date, a.start_time LIMIT 60`,
    [doctorId]
  );
  return { doctor: { ...doc[0], isDemo: doc[0].verificationStatus === 'demo' }, slots };
}

async function book(db, patientId, value) {
  try {
    return await withTransaction(db, async (conn) => {
      const slot = await loadBookableSlot(conn, value.availabilityId, { lock: true });
      if (!slot) throw new HttpError(404, 'This time slot is not available.');
      if (!slot.isFuture) throw new HttpError(409, 'This time slot has already passed. Please choose another one.');
      if (slot.takenBy) throw new HttpError(409, SLOT_TAKEN);
      if (await patientConflict(conn, patientId, slot.slotDate, slot.startTime, slot.endTime)) {
        throw new HttpError(409, 'You already have an appointment at an overlapping time.');
      }
      if (value.submissionId) {
        // The assessment must be the patient's own. Attaching it is the patient's explicit
        // permission for this doctor to read it.
        const [own] = await conn.query('SELECT id FROM questionnaire_submissions WHERE id = ? AND patient_id = ?', [value.submissionId, patientId]);
        if (!own.length) throw new HttpError(400, 'Please fix the highlighted fields.', { submissionId: 'Assessment not found.' });
      }
      const [ins] = await conn.query(
        `INSERT INTO appointments (patient_id, doctor_id, availability_id, submission_id, mode, status, reason)
         VALUES (?, ?, ?, ?, 'virtual', 'Requested', ?)`,
        [patientId, slot.doctorId, slot.id, value.submissionId, value.reason]
      );
      const [[p]] = await conn.query('SELECT full_name AS name FROM patient_profiles WHERE user_id = ?', [patientId]);
      await notifications.notify(conn, slot.doctorId, 'appointment_requested',
        `New appointment request from ${p.name} for ${fmt(slot.slotDate, slot.startTime)}.`, `/doctor/appointments/${ins.insertId}`);
      return ins.insertId;
    }).then((id) => getForPatient(db, patientId, id));
  } catch (err) {
    if (isDup(err)) throw new HttpError(409, SLOT_TAKEN); // the UNIQUE index caught a race
    throw err;
  }
}

const PATIENT_SQL = `
  SELECT ap.id, ap.status, ap.mode, ap.reason, ap.created_at AS createdAt, ap.submission_id AS submissionId,
         ap.cancellation_reason AS cancellationReason, cu.role AS cancelledByRole,
         ap.rescheduled_from_id AS rescheduledFromId,
         (SELECT n.id FROM appointments n WHERE n.rescheduled_from_id = ap.id LIMIT 1) AS rescheduledToId,
         a.slot_date AS slotDate, a.start_time AS startTime, a.end_time AS endTime,
         d.user_id AS doctorId, d.full_name AS doctorName, d.verification_status AS doctorStatus, s.name AS specialtyName,
         (${SLOT_START} <= NOW()) AS isPast
    FROM appointments ap
    JOIN doctor_availability a ON a.id = ap.availability_id
    JOIN doctor_profiles d ON d.user_id = ap.doctor_id
    JOIN specialties s ON s.id = d.specialty_id
    LEFT JOIN users cu ON cu.id = ap.cancelled_by`;

const shapePatient = (r) => ({
  ...r,
  isPast: Boolean(Number(r.isPast)),
  doctorIsDemo: r.doctorStatus === 'demo',
  // No video provider is integrated yet: never show a made-up link.
  meeting: { configured: false, message: 'Video consultation link: not configured yet.' },
});

async function listForPatient(db, patientId) {
  const [rows] = await db.query(`${PATIENT_SQL} WHERE ap.patient_id = ? ORDER BY a.slot_date DESC, a.start_time DESC LIMIT 100`, [patientId]);
  return rows.map(shapePatient);
}

async function getForPatient(db, patientId, id) {
  const [rows] = await db.query(`${PATIENT_SQL} WHERE ap.id = ? AND ap.patient_id = ?`, [id, patientId]);
  return rows[0] ? shapePatient(rows[0]) : null;
}

async function cancelByPatient(db, patientId, id, reason) {
  await withTransaction(db, async (conn) => {
    const [rows] = await conn.query(
      `SELECT ap.id, ap.status, ap.doctor_id AS doctorId, a.slot_date AS slotDate, a.start_time AS startTime,
              (${SLOT_START} <= NOW()) AS isPast
         FROM appointments ap JOIN doctor_availability a ON a.id = ap.availability_id
        WHERE ap.id = ? AND ap.patient_id = ? FOR UPDATE`,
      [id, patientId]
    );
    const appt = rows[0];
    if (!appt) throw new HttpError(404, 'Appointment not found.');
    if (!rules.ACTIVE.includes(appt.status)) throw new HttpError(409, `This appointment is already ${appt.status}.`);
    if (Number(appt.isPast)) throw new HttpError(409, 'This appointment time has passed and can no longer be cancelled online.');
    const [u] = await conn.query(
      `UPDATE appointments SET status = 'Cancelled', cancelled_by = ?, cancellation_reason = ?
        WHERE id = ? AND patient_id = ? AND status = ?`,
      [patientId, reason, id, patientId, appt.status]
    );
    if (!u.affectedRows) throw new HttpError(409, 'This appointment was changed at the same time. Please reload.');
    const [[p]] = await conn.query('SELECT full_name AS name FROM patient_profiles WHERE user_id = ?', [patientId]);
    await notifications.notify(conn, appt.doctorId, 'appointment_cancelled',
      `${p.name} cancelled the appointment on ${fmt(appt.slotDate, appt.startTime)}.`, `/doctor/appointments/${id}`);
  });
  return getForPatient(db, patientId, id);
}

// ------------------------------------------------------------------ doctor side

const DOCTOR_SQL = `
  SELECT ap.id, ap.status, ap.mode, ap.reason, ap.created_at AS createdAt, ap.updated_at AS updatedAt,
         ap.patient_id AS patientId, ap.submission_id AS submissionId,
         ap.cancellation_reason AS cancellationReason, cu.role AS cancelledByRole,
         ap.rescheduled_from_id AS rescheduledFromId,
         (SELECT n.id FROM appointments n WHERE n.rescheduled_from_id = ap.id LIMIT 1) AS rescheduledToId,
         a.id AS availabilityId, a.slot_date AS slotDate, a.start_time AS startTime, a.end_time AS endTime,
         p.full_name AS patientName,
         (${SLOT_START} <= NOW()) AS isPast
    FROM appointments ap
    JOIN doctor_availability a ON a.id = ap.availability_id
    JOIN patient_profiles p ON p.user_id = ap.patient_id
    LEFT JOIN users cu ON cu.id = ap.cancelled_by`;

const VIEWS = {
  requests: { where: "ap.status = 'Requested'", order: 'a.slot_date, a.start_time' },
  upcoming: { where: `ap.status = 'Scheduled' AND ${SLOT_START} > NOW()`, order: 'a.slot_date, a.start_time' },
  awaiting: { where: `ap.status = 'Scheduled' AND ${SLOT_START} <= NOW()`, order: 'a.slot_date, a.start_time' },
  completed: { where: "ap.status = 'Completed'", order: 'a.slot_date DESC, a.start_time DESC' },
  cancelled: { where: "ap.status IN ('Cancelled', 'Rescheduled')", order: 'a.slot_date DESC, a.start_time DESC' },
  all: { where: '1 = 1', order: 'a.slot_date DESC, a.start_time DESC' },
};

const shapeDoctor = ({ patientId, ...r }) => ({
  ...r,
  isPast: Boolean(Number(r.isPast)),
  hasAssessment: r.submissionId !== null && r.submissionId !== undefined,
  meeting: { configured: false, message: 'Video consultation link: not configured yet.' },
});

async function listForDoctor(db, doctorId, view) {
  const v = VIEWS[view] || VIEWS.all; // view comes from a fixed list, never from user text
  const [rows] = await db.query(`${DOCTOR_SQL} WHERE ap.doctor_id = ? AND ${v.where} ORDER BY ${v.order} LIMIT 200`, [doctorId]);
  return rows.map(shapeDoctor);
}

const ageFrom = (dob, today) => {
  if (!dob) return null;
  const [y, m, d] = String(dob).slice(0, 10).split('-').map(Number);
  const [ty, tm, td] = today.split('-').map(Number);
  return ty - y - (tm < m || (tm === m && td < d) ? 1 : 0);
};

// One appointment with the patient information this doctor is allowed to see.
async function getForDoctor(db, doctorId, id) {
  const [rows] = await db.query(`${DOCTOR_SQL} WHERE ap.id = ? AND ap.doctor_id = ?`, [id, doctorId]);
  if (!rows[0]) return null;
  const row = rows[0];
  const appointment = shapeDoctor(row);
  const result = { appointment, patient: null, assessment: null, access: { allowed: false, reason: null } };

  if (!rules.doctorMaySeePatient(row.status)) {
    result.access.reason = `Patient details are not shown for ${row.status.toLowerCase()} appointments.`;
    return result;
  }
  result.access.allowed = true;
  // Only what is needed for the consultation: no email, phone, address or emergency contact.
  const [[p]] = await db.query(
    `SELECT full_name AS fullName, date_of_birth AS dateOfBirth, gender, known_conditions AS knownConditions, allergies
       FROM patient_profiles WHERE user_id = ?`,
    [row.patientId]
  );
  const [[t]] = await db.query('SELECT CURDATE() AS today');
  result.patient = {
    fullName: p.fullName, age: ageFrom(p.dateOfBirth, String(t.today).slice(0, 10)), gender: p.gender,
    knownConditions: p.knownConditions || null, allergies: p.allergies || null,
  };
  if (row.submissionId) {
    // Same patient id as the appointment, so an assessment of another patient can never be shown.
    result.assessment = await questionnaire.getAssessmentForDoctor(db, row.patientId, row.submissionId);
  }
  return result;
}

// Lock the appointment (own only) and the doctor's verification status.
async function lockForDoctor(conn, doctorId, id) {
  const [rows] = await conn.query(
    `SELECT ap.id, ap.status, ap.patient_id AS patientId, ap.submission_id AS submissionId, ap.reason, ap.mode,
            ap.availability_id AS availabilityId, a.slot_date AS slotDate, a.start_time AS startTime,
            (${SLOT_START} <= NOW()) AS isPast
       FROM appointments ap JOIN doctor_availability a ON a.id = ap.availability_id
      WHERE ap.id = ? AND ap.doctor_id = ? FOR UPDATE`,
    [id, doctorId]
  );
  if (!rows[0]) throw new HttpError(404, 'Appointment not found.');
  const [[d]] = await conn.query('SELECT full_name AS name, verification_status AS status FROM doctor_profiles WHERE user_id = ?', [doctorId]);
  return { appt: { ...rows[0], isPast: Boolean(Number(rows[0].isPast)) }, doctor: d };
}

async function setStatus(conn, doctorId, appt, newStatus, extra = {}) {
  const [u] = await conn.query(
    `UPDATE appointments SET status = ?, cancelled_by = ?, cancellation_reason = ?
      WHERE id = ? AND doctor_id = ? AND status = ?`,
    [newStatus, extra.cancelledBy || null, extra.reason || null, appt.id, doctorId, appt.status]
  );
  if (!u.affectedRows) throw new HttpError(409, 'This appointment was changed at the same time. Please reload.');
}

async function doctorAction(db, doctorId, id, action, payload = {}) {
  let resultId = id;
  try {
    await withTransaction(db, async (conn) => {
      const { appt, doctor } = await lockForDoctor(conn, doctorId, id);
      const denied = rules.checkDoctorAction(action, appt, doctor.status);
      if (denied) throw new HttpError(denied.status, denied.message);
      const when = fmt(appt.slotDate, appt.startTime);

      if (action === 'accept') {
        await setStatus(conn, doctorId, appt, 'Scheduled');
        await notifications.notify(conn, appt.patientId, 'appointment_confirmed', `${drName(doctor.name)} confirmed your appointment on ${when}.`, '/appointments');
      }
      if (action === 'cancel') {
        await setStatus(conn, doctorId, appt, 'Cancelled', { cancelledBy: doctorId, reason: payload.reason });
        const verb = appt.status === 'Requested' ? 'declined your appointment request' : 'cancelled your appointment';
        await notifications.notify(conn, appt.patientId, 'appointment_cancelled', `${drName(doctor.name)} ${verb} for ${when}. Reason: ${payload.reason}`, '/appointments');
      }
      if (action === 'complete') {
        await setStatus(conn, doctorId, appt, 'Completed');
        await notifications.notify(conn, appt.patientId, 'appointment_completed', `Your appointment with ${drName(doctor.name)} on ${when} was marked as completed.`, '/appointments');
      }
      if (action === 'reschedule') {
        if (payload.availabilityId === appt.availabilityId) throw new HttpError(400, 'Choose a different time slot.');
        const [slots] = await conn.query(
          `SELECT a.id, a.slot_date AS slotDate, a.start_time AS startTime, a.end_time AS endTime, (${SLOT_START} > NOW()) AS isFuture,
                  (SELECT ap.id FROM appointments ap WHERE ap.active_slot_id = a.id LIMIT 1) AS takenBy
             FROM doctor_availability a WHERE a.id = ? AND a.doctor_id = ? FOR UPDATE`,
          [payload.availabilityId, doctorId]
        );
        const slot = slots[0];
        if (!slot) throw new HttpError(404, 'Time slot not found.'); // other doctors' slots look missing
        if (!Number(slot.isFuture)) throw new HttpError(409, 'The new time slot is in the past.');
        if (slot.takenBy) throw new HttpError(409, SLOT_TAKEN);
        if (await patientConflict(conn, appt.patientId, slot.slotDate, slot.startTime, slot.endTime, appt.id)) {
          throw new HttpError(409, 'The patient already has another appointment at that time.');
        }
        // Keep history: the old row becomes 'Rescheduled' (and frees its slot); a new row points back to it.
        await setStatus(conn, doctorId, appt, 'Rescheduled');
        const [ins] = await conn.query(
          `INSERT INTO appointments (patient_id, doctor_id, availability_id, submission_id, rescheduled_from_id, mode, status, reason)
           VALUES (?, ?, ?, ?, ?, ?, 'Scheduled', ?)`,
          [appt.patientId, doctorId, slot.id, appt.submissionId, appt.id, appt.mode, appt.reason]
        );
        resultId = ins.insertId;
        await notifications.notify(conn, appt.patientId, 'appointment_rescheduled',
          `${drName(doctor.name)} moved your appointment from ${when} to ${fmt(slot.slotDate, slot.startTime)}.`, '/appointments');
      }
    });
  } catch (err) {
    if (isDup(err)) throw new HttpError(409, SLOT_TAKEN);
    throw err;
  }
  return getForDoctor(db, doctorId, resultId);
}

module.exports = {
  listOpenSlotsForPatient, book, listForPatient, getForPatient, cancelByPatient,
  listForDoctor, getForDoctor, doctorAction, VIEWS,
};
