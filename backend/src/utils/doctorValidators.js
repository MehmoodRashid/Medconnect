// Validation for the doctor module, appointments and availability ({ errors, value } style).
const { validatePassword, validateName, normalizeEmail, EMAIL_RE } = require('./validators');
const { validateMobile } = require('./phoneRules');

const clean = (v) => (typeof v === 'string' ? v.trim() : v);
const LICENSE_RE = /^[A-Za-z0-9][A-Za-z0-9 ./-]{2,49}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)(:00)?$/;
const SLOT_LENGTHS = [15, 20, 30, 45, 60];
const MAX_SLOTS_PER_REQUEST = 48;
const MAX_DAYS_AHEAD = 180;

// Fields that only an administrator may change. A doctor's request containing any of them is refused.
const ADMIN_ONLY_FIELDS = ['verificationStatus', 'verification_status', 'verifiedAt', 'verified_at', 'verifiedBy', 'verified_by', 'isActive', 'is_active', 'role'];

function positiveInt(v) {
  const n = typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v) : v;
  return Number.isInteger(n) && n > 0 && n <= 4294967295 ? n : null;
}

function textField(body, key, { required = false, min = 0, max, label }, errors, value) {
  const v = clean(body[key]);
  if (v === undefined || v === null || v === '') {
    if (required) errors[key] = `Enter ${label}.`;
    value[key] = null;
    return;
  }
  if (typeof v !== 'string' || v.length < min || v.length > max) errors[key] = `${label[0].toUpperCase()}${label.slice(1)} must be ${min}-${max} characters.`;
  else value[key] = v;
}

// Shared by doctor registration and doctor profile update.
function doctorProfileFields(body, errors) {
  const value = {};
  value.fullName = clean(body.fullName) || null;
  const nameErr = validateName(value.fullName);
  if (nameErr) errors.fullName = nameErr;
  textField(body, 'qualifications', { required: true, min: 2, max: 500, label: 'your qualifications' }, errors, value);
  textField(body, 'bio', { max: 2000, label: 'the bio' }, errors, value);

  // Optional in the doctor profile (required at registration, below); when given it must be a valid mobile number in international format.
  const phone = clean(body.phone);
  if (phone) {
    const mobile = validateMobile(phone);
    if (mobile.error) errors.phone = mobile.error;
    else value.phone = mobile.value;
  } else value.phone = null;

  const exp = body.experienceYears;
  if (exp === undefined || exp === null || exp === '') value.experienceYears = null;
  else {
    const n = typeof exp === 'string' && /^\d+$/.test(exp.trim()) ? Number(exp) : exp;
    if (!Number.isInteger(n) || n < 0 || n > 70) errors.experienceYears = 'Enter years of experience (0-70).';
    else value.experienceYears = n;
  }

  value.specialtyId = positiveInt(body.specialtyId);
  if (!value.specialtyId) errors.specialtyId = 'Select your specialty.';

  const lic = clean(body.licenseNumber);
  if (!lic) value.licenseNumber = null;
  else if (typeof lic !== 'string' || !LICENSE_RE.test(lic)) errors.licenseNumber = 'Enter a valid licence / registration number (3-50 letters, numbers, spaces, . / -).';
  else value.licenseNumber = lic;
  return value;
}

function validateDoctorRegistration(body = {}) {
  const errors = {};
  const value = doctorProfileFields(body || {}, errors);
  // A mobile number is required when a doctor signs up (optional later in the profile, as before).
  if (!value.phone && !errors.phone) errors.phone = 'Enter your mobile number.';
  if (!value.licenseNumber && !errors.licenseNumber) errors.licenseNumber = 'Enter your medical licence / registration number so an administrator can verify you.';
  value.email = normalizeEmail(body.email);
  if (!EMAIL_RE.test(value.email) || value.email.length > 255) errors.email = 'Enter a valid email address.';
  const pwErr = validatePassword(body.password);
  if (pwErr) errors.password = pwErr;
  value.password = body.password;
  return { errors, value };
}

function validateDoctorProfileUpdate(body = {}) {
  const errors = {};
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { errors: { form: 'Invalid request.' }, value: null, adminFieldAttempt: false };
  const adminFieldAttempt = ADMIN_ONLY_FIELDS.some((k) => Object.prototype.hasOwnProperty.call(body, k));
  const value = doctorProfileFields(body, errors);
  return { errors, value, adminFieldAttempt };
}

// "HH:MM" or "HH:MM:SS" (seconds must be 00) -> "HH:MM:00"
function normTime(v) {
  if (typeof v !== 'string' || !TIME_RE.test(v.trim())) return null;
  return `${v.trim().slice(0, 5)}:00`;
}
const minutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const toTime = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00`;

function validDate(v) {
  if (typeof v !== 'string' || !DATE_RE.test(v)) return null;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v ? v : null;
}

// Whole days between two YYYY-MM-DD strings (b - a), calendar based, no timezone effects.
const dayDiff = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

// POST /api/doctor/availability
// { date, startTime, endTime }                -> one slot from start to end (10-240 minutes)
// { date, startTime, endTime, slotMinutes }   -> the range split into consecutive slots
// today = the server's current date (YYYY-MM-DD), used only for the "too far ahead" check;
// "not in the past" is checked against the database clock by the service.
function validateAvailability(body = {}, today) {
  const errors = {};
  const value = {};
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { errors: { form: 'Invalid request.' }, value: null };
  value.date = validDate(body.date);
  if (!value.date) errors.date = 'Enter a valid date.';
  else if (today && dayDiff(today, value.date) > MAX_DAYS_AHEAD) errors.date = `Slots can be published at most ${MAX_DAYS_AHEAD} days ahead.`;
  else if (today && dayDiff(today, value.date) < 0) errors.date = 'The date is in the past.';

  const start = normTime(body.startTime);
  const end = normTime(body.endTime);
  if (!start) errors.startTime = 'Enter a valid start time (HH:MM).';
  if (!end) errors.endTime = 'Enter a valid end time (HH:MM).';

  let slotMinutes = null;
  if (body.slotMinutes !== undefined && body.slotMinutes !== null && body.slotMinutes !== '') {
    slotMinutes = Number(body.slotMinutes);
    if (!SLOT_LENGTHS.includes(slotMinutes)) errors.slotMinutes = `Slot length must be one of ${SLOT_LENGTHS.join(', ')} minutes.`;
  }

  value.slots = [];
  if (start && end && !errors.slotMinutes) {
    const s = minutes(start);
    const e = minutes(end);
    if (e <= s) errors.endTime = 'End time must be after the start time.';
    else if (!slotMinutes) {
      if (e - s < 10 || e - s > 240) errors.endTime = 'A single slot must be between 10 minutes and 4 hours.';
      else value.slots.push({ startTime: start, endTime: end });
    } else {
      if (e - s > 12 * 60) errors.endTime = 'A range can be at most 12 hours.';
      for (let m = s; m + slotMinutes <= e; m += slotMinutes) value.slots.push({ startTime: toTime(m), endTime: toTime(m + slotMinutes) });
      if (!errors.endTime && !value.slots.length) errors.endTime = 'The range is shorter than one slot.';
      if (value.slots.length > MAX_SLOTS_PER_REQUEST) errors.endTime = `At most ${MAX_SLOTS_PER_REQUEST} slots can be created at once.`;
    }
  }
  return { errors, value };
}

// PUT /api/doctor/availability/:id  { date, startTime, endTime }
function validateSlotUpdate(body = {}, today) {
  const { errors, value } = validateAvailability({ ...(body || {}), slotMinutes: undefined }, today);
  return { errors, value: value && value.slots ? { date: value.date, ...value.slots[0] } : value };
}

// Reason text: required for doctor cancellations, optional for patients.
function validateReason(body, { required, min = 5, max = 255 }) {
  const raw = body && typeof body === 'object' ? clean(body.reason) : undefined;
  if (raw === undefined || raw === null || raw === '') {
    return required ? { error: 'Please give a reason (it is shown to the patient).' } : { value: null };
  }
  if (typeof raw !== 'string' || raw.length < min || raw.length > max) return { error: `The reason must be ${min}-${max} characters.` };
  return { value: raw };
}

// POST /api/appointments  { availabilityId, submissionId?, reason? }
function validateBooking(body = {}) {
  const errors = {};
  const value = {};
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { errors: { form: 'Invalid request.' }, value: null };
  value.availabilityId = positiveInt(body.availabilityId);
  if (!value.availabilityId) errors.availabilityId = 'Choose a time slot.';
  if (body.submissionId === undefined || body.submissionId === null || body.submissionId === '') value.submissionId = null;
  else {
    value.submissionId = positiveInt(body.submissionId);
    if (!value.submissionId) errors.submissionId = 'Invalid assessment.';
  }
  const r = validateReason(body, { required: false, min: 3, max: 500 });
  if (r.error) errors.reason = r.error; else value.reason = r.value;
  return { errors, value };
}

module.exports = {
  validateDoctorRegistration, validateDoctorProfileUpdate, validateAvailability, validateSlotUpdate,
  validateReason, validateBooking, positiveInt, validDate, addDays, dayDiff, ADMIN_ONLY_FIELDS,
  SLOT_LENGTHS, MAX_DAYS_AHEAD,
};
