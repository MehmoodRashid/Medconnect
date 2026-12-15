// Run: npm test   (uses Node's built-in test runner; no database needed)
const test = require('node:test');
const assert = require('node:assert');
const nodemailer = require('nodemailer');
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
test('email: malformed addresses rejected; accepted ones reach exactly that address', async () => {
  const malformed = [
    'foo,victim@x.com', 'x<victim@x.com>', 'Ali <a@x.com>', 'a;b@x.com', '"a"@x.com', 'a(b)@x.com', 'a:b@x.com', 'a@x.com>', // misread by the mail library
    '.a@x.com', 'a.@x.com', 'a..b@x.com', `${'a'.repeat(65)}@x.com`, '@x.com', 'a b@x.com', 'a@x.com\nBcc:b@y.com', // before the @
    'a@x', 'a@x.c', 'a@.x.com', 'a@x.com.', 'a@x..com', 'a@-x.com', 'a@x-.com', 'a@x_y.com', 'a@@x.com', 'a@192.168.1.10', 'a@[192.168.1.10]', 'a@x.123', // domain
  ];
  for (const email of malformed) assert.ok(validatePatientRegistration({ ...good, email }).errors.email, email);
  const transport = nodemailer.createTransport({ streamTransport: true }); // builds the message, sends nothing
  for (const email of ['bscs2380227@szabist.pk', 'bsse2380237@szabist.pk', 'BSSE2380237@szabist.pk', 'ali.khan@gmail.com', 'you+demo.patient@gmail.com', 'a+b+c@gmail.com', "o'brien_1@mail.example.co.uk", 'a@3m.com', 'demo.patient@medconnect.test']) {
    const { errors, value } = validatePatientRegistration({ ...good, email });
    assert.strictEqual(errors.email, undefined, email);
    const { envelope } = await transport.sendMail({ from: 's@example.com', to: value.email, text: 't' });
    assert.deepStrictEqual(envelope.to, [email.toLowerCase()]);
  }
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
