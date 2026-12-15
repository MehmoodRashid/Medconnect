// Run: npm test   (uses Node's built-in test runner; no database needed)
const test = require('node:test');
const assert = require('node:assert');
const { validatePatientRegistration, validateProfileUpdate } = require('./src/utils/validators');

const good = {
  fullName: 'Test Patient', email: 'Test@Example.com', password: 'Passw0rd!OK',
  dateOfBirth: '2000-01-31', gender: 'female', phone: '+923001234567',
};

test('valid registration passes and email is lower-cased', () => {
  const { errors, value } = validatePatientRegistration(good);
  assert.deepStrictEqual(errors, {});
  assert.strictEqual(value.email, 'test@example.com');
});
test('missing fields are reported', () => {
  const { errors } = validatePatientRegistration({});
  for (const k of ['fullName', 'email', 'password', 'dateOfBirth', 'gender', 'phone']) assert.ok(errors[k], k);
});
test('weak passwords rejected', () => {
  assert.ok(validatePatientRegistration({ ...good, password: 'short1' }).errors.password);
  assert.ok(validatePatientRegistration({ ...good, password: 'onlyletters' }).errors.password);
  assert.ok(validatePatientRegistration({ ...good, password: '12345678' }).errors.password);
  assert.ok(validatePatientRegistration({ ...good, password: 'Passw0rdOK' }).errors.password, 'no special character');
  assert.ok(validatePatientRegistration({ ...good, password: 'Pa$$w0rd' }).errors.password, 'only 8 characters');
});
test('bad email, future DOB and impossible date rejected', () => {
  assert.ok(validatePatientRegistration({ ...good, email: 'nope' }).errors.email);
  assert.ok(validatePatientRegistration({ ...good, dateOfBirth: '2999-01-01' }).errors.dateOfBirth);
  assert.ok(validatePatientRegistration({ ...good, dateOfBirth: '2001-02-30' }).errors.dateOfBirth);
});
test('invalid gender and phone rejected', () => {
  assert.ok(validatePatientRegistration({ ...good, gender: 'x' }).errors.gender);
  assert.ok(validatePatientRegistration({ ...good, phone: 'abc' }).errors.phone);
  assert.ok(validatePatientRegistration({ ...good, phone: '0300-1234567' }).errors.phone, 'sign-up needs +country format');
});
test('profile update does not require email/password; phone must be international (E.164)', () => {
  assert.deepStrictEqual(validateProfileUpdate(good).errors, {});
  assert.ok(validateProfileUpdate({ ...good, phone: '0300-1234567' }).errors.phone, 'the profile page now sends +92... from the country picker');
  assert.ok(validateProfileUpdate({ ...good, fullName: '999' }).errors.fullName);
});
