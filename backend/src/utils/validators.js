// Plain validation helpers (no libraries) so the rules are easy to read and explain.
const GENDERS = ['male', 'female', 'other', 'prefer_not_to_say'];
const { validateMobile } = require('./phoneRules');
// Plain addresses only. Characters such as , ; < > ( ) " make the mail library send to a different
// address than the one stored, so a login code could reach someone else. Dots must be between other
// characters, the part before @ is at most 64 long, and the last domain part starts with a letter.
const EMAIL_RE = /^(?=.{1,64}@)[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/i;
const PHONE_RE = /^[0-9+\-\s()]{7,20}$/;
// Names: letters (any language), spaces, digits mixed with letters, and . ' - ( ) as used in real
// and existing names (e.g. "Dr. O'Brien", "Ali Khan 2nd", "Demo Patient (sample)").
// Not allowed: digits only, other special characters (e.g. @ # $ % < > ; /).
const NAME_RE = /^(?=.*\p{L})[\p{L}\p{M}0-9 .'()-]{2,120}$/u;
function validateName(value) {
  if (typeof value !== 'string' || !value.trim()) return 'Enter your full name.';
  const v = value.trim();
  if (v.length < 2 || v.length > 120) return 'Name must be 2-120 characters.';
  if (/^[\d\s.'()-]+$/.test(v)) return 'Name cannot be only numbers.';
  if (!NAME_RE.test(v)) return "Name can contain letters, numbers, spaces and . ' - ( ) only.";
  return null;
}

const clean = (v) => (typeof v === 'string' ? v.trim() : v);

function validateDateOfBirth(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return 'Enter a valid date of birth.';
  const d = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) return 'Enter a valid date of birth.';
  const now = new Date();
  if (d > now) return 'Date of birth cannot be in the future.';
  if (now.getUTCFullYear() - d.getUTCFullYear() > 120) return 'Enter a valid date of birth.';
  return null;
}

// Password policy for NEW accounts (sign-up). Existing accounts keep logging in with
// their current password: login does not re-check this policy.
// KEEP IN SYNC with frontend/src/utils/passwordRules.js (backend/auth-ui.test.js checks they match).
const PASSWORD_RULES = [
  { key: 'length', test: (v) => v.length >= 10, message: 'at least 10 characters' },
  { key: 'upper', test: (v) => /[A-Z]/.test(v), message: 'an uppercase letter (A-Z)' },
  { key: 'lower', test: (v) => /[a-z]/.test(v), message: 'a lowercase letter (a-z)' },
  { key: 'number', test: (v) => /[0-9]/.test(v), message: 'a number (0-9)' },
  { key: 'special', test: (v) => /[^A-Za-z0-9\s]/.test(v), message: 'a special character (e.g. ! @ # $ %)' },
];

function validatePassword(value) {
  if (typeof value !== 'string' || !value) return 'Enter a password.';
  if (value.length > 72) return 'Password must be at most 72 characters.'; // bcrypt limit
  const missing = PASSWORD_RULES.filter((r) => !r.test(value)).map((r) => r.message);
  if (missing.length) return `Password needs ${missing.join(', ')}.`;
  return null;
}

// Fields shared by registration and profile update.
function validateProfileFields(body, errors) {
  const v = {};
  v.fullName = clean(body.fullName);
  const nameErr = validateName(v.fullName);
  if (nameErr) errors.fullName = nameErr;

  v.dateOfBirth = clean(body.dateOfBirth);
  const dobErr = validateDateOfBirth(v.dateOfBirth);
  if (dobErr) errors.dateOfBirth = dobErr;

  v.gender = clean(body.gender);
  if (!GENDERS.includes(v.gender)) errors.gender = 'Select a gender option.';

  // Mobile number in international format (e.g. +923041542526), checked with libphonenumber-js.
  const mobile = validateMobile(clean(body.phone));
  if (mobile.error) errors.phone = mobile.error;
  else v.phone = mobile.value;

  for (const [key, max] of [['address', 255], ['emergencyContactName', 120], ['knownConditions', 2000], ['allergies', 2000]]) {
    const val = clean(body[key]);
    if (val !== undefined && val !== null && val !== '') {
      if (typeof val !== 'string' || val.length > max) errors[key] = `Must be at most ${max} characters.`;
      else v[key] = val;
    } else v[key] = null;
  }
  const ecp = clean(body.emergencyContactPhone);
  if (ecp) {
    if (!PHONE_RE.test(ecp)) errors.emergencyContactPhone = 'Enter a valid phone number.';
    else v.emergencyContactPhone = ecp;
  } else v.emergencyContactPhone = null;
  return v;
}

// Emails are compared and stored trimmed and lower-cased, so "Ali@Gmail.com" and "ali@gmail.com"
// are the same account.
const normalizeEmail = (v) => (typeof v === 'string' ? v.trim().toLowerCase() : '');

function validatePatientRegistration(body = {}) {
  const errors = {};
  const value = validateProfileFields(body, errors);
  value.email = normalizeEmail(body.email);
  if (!EMAIL_RE.test(value.email) || value.email.length > 255) errors.email = 'Enter a valid email address.';
  const pwErr = validatePassword(body.password);
  if (pwErr) errors.password = pwErr;
  value.password = body.password;
  return { errors, value };
}

function validateProfileUpdate(body = {}) {
  const errors = {};
  const value = validateProfileFields(body, errors);
  return { errors, value };
}

module.exports = { validatePatientRegistration, validateProfileUpdate, validatePassword, validateName, normalizeEmail, PASSWORD_RULES, EMAIL_RE, PHONE_RE };
