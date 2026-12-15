// Run: npm test   (no database needed)
// Unit tests for the doctor module: verification permissions, appointment status rules and
// input validation. Database behaviour is covered by: npm run smoke:doctor (backend running).
const test = require('node:test');
const assert = require('node:assert');
const rules = require('./src/services/appointmentRules');
const v = require('./src/utils/doctorValidators');

const TODAY = '2026-10-23';

// ------------------------------------------------------------ verification permissions

test('verified and demo doctors have full use; unverified/rejected do not', () => {
  for (const s of ['verified', 'demo']) {
    const p = rules.doctorPermissions(s);
    assert.ok(p.visibleToPatients && p.canAcceptAppointments && p.canReschedule && p.canPublishSlots, s);
    assert.strictEqual(p.canEditSpecialtyAndLicense, false, s);
  }
  const u = rules.doctorPermissions('unverified');
  assert.deepStrictEqual([u.visibleToPatients, u.canAcceptAppointments, u.canPublishSlots, u.canEditSpecialtyAndLicense], [false, false, true, true]);
  const r = rules.doctorPermissions('rejected');
  assert.deepStrictEqual([r.visibleToPatients, r.canAcceptAppointments, r.canPublishSlots, r.canEditSpecialtyAndLicense], [false, false, false, true]);
  const unknown = rules.doctorPermissions('something-else');
  assert.ok(!unknown.canAcceptAppointments && !unknown.visibleToPatients);
});

// ------------------------------------------------------------ status transitions

const appt = (status, isPast = false) => ({ status, isPast });

test('accept: only future Requested appointments, only verified/demo doctors', () => {
  assert.strictEqual(rules.checkDoctorAction('accept', appt('Requested'), 'verified'), null);
  assert.strictEqual(rules.checkDoctorAction('accept', appt('Requested'), 'demo'), null);
  assert.strictEqual(rules.checkDoctorAction('accept', appt('Requested'), 'unverified').status, 403);
  assert.strictEqual(rules.checkDoctorAction('accept', appt('Requested'), 'rejected').status, 403);
  assert.strictEqual(rules.checkDoctorAction('accept', appt('Requested', true), 'verified').status, 409);
  for (const s of ['Scheduled', 'Completed', 'Cancelled', 'Rescheduled']) assert.strictEqual(rules.checkDoctorAction('accept', appt(s), 'verified').status, 409, s);
});

test('cancel: allowed for active appointments by any doctor status, never for final ones', () => {
  for (const s of ['verified', 'demo', 'unverified', 'rejected']) {
    assert.strictEqual(rules.checkDoctorAction('cancel', appt('Requested'), s), null);
    assert.strictEqual(rules.checkDoctorAction('cancel', appt('Scheduled', true), s), null);
  }
  for (const s of rules.FINAL) assert.strictEqual(rules.checkDoctorAction('cancel', appt(s), 'verified').status, 409);
});

test('complete: only Scheduled and only after the start time', () => {
  assert.strictEqual(rules.checkDoctorAction('complete', appt('Scheduled', true), 'verified'), null);
  assert.strictEqual(rules.checkDoctorAction('complete', appt('Scheduled', false), 'verified').status, 409);
  assert.strictEqual(rules.checkDoctorAction('complete', appt('Requested', true), 'verified').status, 409);
});

test('reschedule: active appointments, verified/demo doctors only', () => {
  assert.strictEqual(rules.checkDoctorAction('reschedule', appt('Requested'), 'demo'), null);
  assert.strictEqual(rules.checkDoctorAction('reschedule', appt('Scheduled'), 'verified'), null);
  assert.strictEqual(rules.checkDoctorAction('reschedule', appt('Scheduled'), 'unverified').status, 403);
  assert.strictEqual(rules.checkDoctorAction('reschedule', appt('Completed'), 'verified').status, 409);
  assert.strictEqual(rules.checkDoctorAction('fly', appt('Requested'), 'verified').status, 400);
});

test('doctors see patient details only for requested, scheduled or completed appointments', () => {
  assert.deepStrictEqual(['Requested', 'Scheduled', 'Completed', 'Cancelled', 'Rescheduled'].map(rules.doctorMaySeePatient), [true, true, true, false, false]);
});

// ------------------------------------------------------------ profile + registration validation

const reg = { email: 'Doc@Example.com', password: 'Passw0rd!OK', fullName: 'Dr. Test', qualifications: 'MBBS', specialtyId: 3, licenseNumber: 'PMDC-12345', phone: '+923001234567' };

test('doctor registration: valid input passes, email lower-cased', () => {
  const { errors, value } = v.validateDoctorRegistration(reg);
  assert.deepStrictEqual(errors, {});
  assert.strictEqual(value.email, 'doc@example.com');
  assert.strictEqual(value.specialtyId, 3);
});

test('doctor registration: licence number and other required fields are checked', () => {
  const { errors } = v.validateDoctorRegistration({});
  for (const k of ['email', 'password', 'fullName', 'qualifications', 'specialtyId', 'licenseNumber', 'phone']) assert.ok(errors[k], k);
  assert.ok(v.validateDoctorRegistration({ ...reg, licenseNumber: "x'; DROP TABLE users;--" }).errors.licenseNumber);
  assert.ok(v.validateDoctorRegistration({ ...reg, specialtyId: 'abc' }).errors.specialtyId);
  assert.ok(v.validateDoctorRegistration({ ...reg, experienceYears: 99 }).errors.experienceYears);
  assert.ok(v.validateDoctorRegistration({ ...reg, phone: 'call me' }).errors.phone);
  assert.ok(v.validateDoctorRegistration({ ...reg, phone: '+92123' }).errors.phone);
  assert.strictEqual(v.validateDoctorRegistration({ ...reg, phone: '+923041542526' }).value.phone, '+923041542526');
  assert.ok(v.validateDoctorRegistration({ ...reg, phone: '' }).errors.phone, 'mobile number required at doctor sign-up');
  assert.ok(v.validateDoctorRegistration({ ...reg, fullName: '12345' }).errors.fullName, 'digits-only name rejected');
  assert.strictEqual(v.validateDoctorProfileUpdate({ ...reg, phone: '' }).value.phone, null, 'still optional in the profile');
  assert.ok(v.validateDoctorRegistration({ ...reg, password: 'Passw0rdOK' }).errors.password, 'needs a special character');
  assert.ok(v.validateDoctorRegistration({ ...reg, password: 'short' }).errors.password);
});

test('profile update: admin-only fields are detected, never accepted', () => {
  const body = { fullName: 'Dr. Test', qualifications: 'MBBS', specialtyId: 3 };
  assert.strictEqual(v.validateDoctorProfileUpdate(body).adminFieldAttempt, false);
  for (const k of ['verificationStatus', 'verification_status', 'verifiedAt', 'verifiedBy', 'role', 'isActive']) {
    assert.strictEqual(v.validateDoctorProfileUpdate({ ...body, [k]: 'verified' }).adminFieldAttempt, true, k);
  }
  assert.ok(v.validateDoctorProfileUpdate([]).errors.form);
  assert.strictEqual(v.validateDoctorProfileUpdate({ ...body, experienceYears: '12' }).value.experienceYears, 12);
});

// ------------------------------------------------------------ availability validation

test('availability: single slot and split ranges', () => {
  const one = v.validateAvailability({ date: '2026-11-01', startTime: '10:00', endTime: '10:30' }, TODAY);
  assert.deepStrictEqual(one.errors, {});
  assert.deepStrictEqual(one.value.slots, [{ startTime: '10:00:00', endTime: '10:30:00' }]);
  const range = v.validateAvailability({ date: '2026-11-01', startTime: '09:00', endTime: '10:45', slotMinutes: 30 }, TODAY);
  assert.deepStrictEqual(range.errors, {});
  assert.deepStrictEqual(range.value.slots.map((s) => s.startTime), ['09:00:00', '09:30:00', '10:00:00']); // partial last slot not created
});

test('availability: invalid input is rejected', () => {
  const bad = (b) => v.validateAvailability({ date: '2026-11-01', startTime: '10:00', endTime: '10:30', ...b }, TODAY).errors;
  assert.ok(bad({ date: '2026-02-30' }).date);
  assert.ok(bad({ date: '01/11/2026' }).date);
  assert.ok(bad({ date: '2026-10-22' }).date, 'yesterday');
  assert.ok(bad({ date: '2027-06-01' }).date, 'more than 180 days ahead');
  assert.ok(bad({ startTime: '25:00' }).startTime);
  assert.ok(bad({ endTime: '09:00' }).endTime, 'end before start');
  assert.ok(bad({ endTime: '10:05' }).endTime, 'shorter than 10 minutes');
  assert.ok(bad({ endTime: '15:00' }).endTime, 'single slot longer than 4 hours');
  assert.ok(bad({ slotMinutes: 7 }).slotMinutes);
  assert.ok(bad({ startTime: '00:00', endTime: '23:59', slotMinutes: 15 }).endTime, 'range > 12h / too many slots');
  assert.ok(bad({ startTime: '10:00', endTime: '10:10', slotMinutes: 30 }).endTime, 'range shorter than one slot');
  assert.ok(v.validateAvailability(null, TODAY).errors.form);
});

test('slot update reuses the same rules (single slot)', () => {
  const ok = v.validateSlotUpdate({ date: '2026-11-02', startTime: '11:00', endTime: '11:30', slotMinutes: 15 }, TODAY);
  assert.deepStrictEqual(ok.errors, {});
  assert.deepStrictEqual(ok.value, { date: '2026-11-02', startTime: '11:00:00', endTime: '11:30:00' });
});

// ------------------------------------------------------------ booking + reasons

test('booking and reason validation', () => {
  assert.deepStrictEqual(v.validateBooking({ availabilityId: 5 }).errors, {});
  assert.strictEqual(v.validateBooking({ availabilityId: '5', submissionId: '9' }).value.submissionId, 9);
  assert.ok(v.validateBooking({}).errors.availabilityId);
  assert.ok(v.validateBooking({ availabilityId: -1 }).errors.availabilityId);
  assert.ok(v.validateBooking({ availabilityId: 1, submissionId: 'x' }).errors.submissionId);
  assert.ok(v.validateReason({}, { required: true }).error);
  assert.ok(v.validateReason({ reason: 'no' }, { required: true }).error, 'too short');
  assert.strictEqual(v.validateReason({ reason: '  Doctor unavailable ' }, { required: true }).value, 'Doctor unavailable');
  assert.strictEqual(v.validateReason({}, { required: false }).value, null);
});

test('date helpers are calendar based', () => {
  assert.strictEqual(v.addDays('2026-12-31', 1), '2027-01-01');
  assert.strictEqual(v.dayDiff('2026-10-23', '2026-11-22'), 30);
  assert.strictEqual(v.positiveInt('12'), 12);
  assert.strictEqual(v.positiveInt('12abc'), null);
  assert.strictEqual(v.positiveInt(0), null);
});
