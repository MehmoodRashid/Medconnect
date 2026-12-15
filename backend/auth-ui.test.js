// Run: npm test   (no database needed)
// Sign-up password policy, name rule, mobile number rules (libphonenumber-js) and OTP helpers. Also checks that the frontend copies
// (shown live in the sign-up forms) match the backend rules (which are enforced).
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { validatePassword, PASSWORD_RULES } = require('./src/utils/validators');
const { validateMobile } = require('./src/utils/phoneRules');
const { validateName } = require('./src/utils/validators');
// The OTP/mail helpers read config/env.js; give it harmless test-only values when no .env exists
// (nothing here connects to the database or sends email).
for (const [k, val] of Object.entries({ DB_HOST: 'localhost', DB_USER: 'test', DB_NAME: 'medconnect_test', JWT_SECRET: 'unit-test-only-secret-0123456789abcdef' })) {
  if (!process.env[k]) process.env[k] = val;
}
const otp = require('./src/services/otpService');
const mail = require('./src/services/mailService');

const FRONTEND_UTILS = path.join(__dirname, '..', 'frontend', 'src', 'utils');
const loadFrontend = (file) => import(pathToFileURL(path.join(FRONTEND_UTILS, file)).href);

const SAMPLES = ['', 'a', 'password', 'Password1', 'Password12', 'Password1!', 'Passw0rd!OK', 'PASSWORD1!X', 'password1!x',
  'Pass word1!', 'Ab1!Ab1!Ab', 'Demo@12345', 'ÄÖÜäöü1234', '1234567890!', `Aa1!${'x'.repeat(70)}`];

test('password policy: 10+ chars, upper, lower, number, special', () => {
  assert.strictEqual(validatePassword('Passw0rd!OK'), null);
  assert.strictEqual(validatePassword('Demo@12345'), null, 'demo account password still meets the policy');
  assert.strictEqual(validatePassword('Password1!'), null, 'exactly 10 characters is enough');
  assert.match(validatePassword('Passwor1!'), /10 characters/, '9 characters is not');
});

test('password policy: each missing requirement is named', () => {
  assert.match(validatePassword('passw0rd!ok'), /uppercase/);
  assert.match(validatePassword('PASSW0RD!OK'), /lowercase/);
  assert.match(validatePassword('Password!OK'), /number/);
  assert.match(validatePassword('Passw0rdOK1'), /special/);
  assert.match(validatePassword('Pw0!'), /10 characters/);
  assert.match(validatePassword(`Aa1!${'x'.repeat(70)}`), /72/);
  assert.ok(validatePassword(undefined));
  assert.ok(validatePassword(12345678901));
});

test('frontend and backend password rules agree on every sample', async () => {
  const fe = await loadFrontend('passwordRules.js');
  assert.deepStrictEqual(fe.PASSWORD_RULES.map((r) => r.key), PASSWORD_RULES.map((r) => r.key));
  for (const s of SAMPLES) {
    assert.strictEqual(fe.checkPassword(s).allMet, validatePassword(s) === null, `sample "${s}"`);
  }
  assert.strictEqual(fe.checkPassword('').strength, null);
  assert.strictEqual(fe.checkPassword('abc').strength, 'weak');
  assert.strictEqual(fe.checkPassword('Abc1').strength, 'medium');
  assert.strictEqual(fe.checkPassword('Passw0rd!OK').strength, 'strong');
});

test('Pakistan mobile numbers', () => {
  assert.deepStrictEqual(validateMobile('+923041542526'), { value: '+923041542526', country: 'PK' });
  assert.ok(validateMobile('+92304154252').error, 'too short');
  assert.ok(validateMobile('+9230415425261').error, 'too long');
  assert.ok(validateMobile('+924041542526').error, 'must start with 3 after +92');
  assert.deepStrictEqual(validateMobile('+9203041542526'), { value: '+923041542526', country: 'PK' }, 'an extra leading 0 is removed before storing');
  assert.ok(validateMobile('+92 304 1542526').error, 'digits only (frontend removes spaces)');
  assert.ok(validateMobile('03041542526').error, 'needs +country code');
  assert.ok(validateMobile('+92923041542526').error, 'country code twice');
  assert.match(validateMobile('+921234567890').error, /Pakistan|mobile number/);
  assert.ok(validateMobile('').error);
  assert.ok(validateMobile(null).error);
});

test('other countries use their own format (libphonenumber-js metadata)', () => {
  assert.deepStrictEqual(validateMobile('+919876543210'), { value: '+919876543210', country: 'IN' });
  assert.deepStrictEqual(validateMobile('+93701234567'), { value: '+93701234567', country: 'AF' });
  assert.strictEqual(validateMobile('+447400123456').country, 'GB');
  assert.ok(['US', 'CA'].includes(validateMobile('+12015550123').country));
  assert.strictEqual(validateMobile('+971501234567').country, 'AE');
  assert.ok(validateMobile('+971401234567').error, 'UAE landline is not a mobile number');
  assert.ok(validateMobile('+911234567890').error, 'Indian mobiles start with 6-9');
  assert.ok(validateMobile('+999123456789').error, 'unknown country code');
});

test('frontend country list: Pakistan first and default, all countries with flag, name and code', async () => {
  const fe = await loadFrontend('phoneRules.js');
  assert.strictEqual(fe.DEFAULT_COUNTRY, 'PK');
  assert.strictEqual(fe.COUNTRIES[0].iso, 'PK');
  assert.strictEqual(fe.countryByIso('PK').dial, '92');
  assert.strictEqual(fe.countryByIso('IN').dial, '91');
  assert.strictEqual(fe.countryByIso('AF').dial, '93');
  assert.strictEqual(new Set(fe.COUNTRIES.map((c) => c.iso)).size, fe.COUNTRIES.length, 'no duplicates');
  for (const c of fe.COUNTRIES) {
    assert.match(c.iso, /^[A-Z]{2}$/);
    assert.match(c.dial, /^\d{1,4}$/);
    assert.ok(c.name && c.flag, c.iso);
  }
  const rest = fe.COUNTRIES.slice(1).map((c) => c.name);
  assert.deepStrictEqual(rest, [...rest].sort((a, b) => a.localeCompare(b)), 'A-Z after Pakistan');
});

test('what the frontend sends passes the backend (E.164, fits VARCHAR(20))', async () => {
  const fe = await loadFrontend('phoneRules.js');
  for (const [iso, national] of [['PK', '3041542526'], ['IN', '9876543210'], ['AF', '701234567'], ['GB', '7400123456'], ['AE', '501234567']]) {
    assert.strictEqual(fe.validateNational(national, iso), null, iso);
    const full = fe.toInternational(national, iso);
    assert.strictEqual(validateMobile(full).value, full, iso);
    assert.ok(full.length <= 20, iso);
    assert.deepStrictEqual(fe.fromStored(full), { country: iso, national }, `${iso} round trip`);
  }
  assert.deepStrictEqual(fe.fromStored(''), { country: 'PK', national: '' });
  assert.deepStrictEqual(fe.fromStored('0300-1234567'), { country: 'PK', national: '3001234567' }, 'older local format is converted');
});

test('frontend number cleaning: digits only, no repeated country code, no leading 0', async () => {
  const fe = await loadFrontend('phoneRules.js');
  const n = (raw, iso = 'PK') => fe.normalizeNational(raw, iso);
  assert.strictEqual(n('3041542526'), '3041542526');
  assert.strictEqual(n('+92 304 1542526'), '3041542526');
  assert.strictEqual(n('+92-304-1542526'), '3041542526');
  assert.strictEqual(n('923041542526'), '3041542526');
  assert.strictEqual(n('03041542526'), '3041542526');
  assert.strictEqual(n('abc304x1542526'), '3041542526');
  assert.strictEqual(n('+44 07400 123456', 'GB'), '7400123456');
  assert.strictEqual(n('+1 (201) 555-0123', 'US'), '2015550123');
  assert.strictEqual(fe.validateNational('', 'PK'), 'Enter your mobile number.');
  assert.strictEqual(fe.validateNational('', 'PK', { required: false }), null);
  assert.match(fe.validateNational('123', 'PK'), /Pakistan/);
  assert.strictEqual(fe.toInternational('', 'PK'), '');
});

const NAMES_OK = ['Ali Khan', 'Muhammad Ali 2', 'Dr. Sara O\'Neil', 'Anne-Marie', 'José Núñez', 'محمد علی', 'Ali2', 'Zoe (Jr)'];
const NAMES_BAD = ['', ' ', 'A', '12345', '12 34', 'Ali@Khan', 'Ali_Khan', 'Ali<script>', 'Ali; DROP', 'x'.repeat(121)];

test('name rule: letters, spaces, digits with letters; not digits-only or other symbols', () => {
  for (const nm of NAMES_OK) assert.strictEqual(validateName(nm), null, nm);
  for (const nm of NAMES_BAD) assert.ok(validateName(nm), `"${nm}" should be rejected`);
  assert.match(validateName('12345'), /only numbers/);
});

test('frontend and backend name rules agree', async () => {
  const fe = await loadFrontend('nameRules.js');
  for (const nm of [...NAMES_OK, ...NAMES_BAD]) assert.strictEqual(fe.validateName(nm) === null, validateName(nm) === null, `"${nm}"`);
});

test('OTP helpers: 6 digits, hashed per challenge, email masked', () => {
  for (let i = 0; i < 200; i++) assert.match(otp.generateCode(), /^\d{6}$/);
  const h = otp.hashCode('a'.repeat(32), '123456');
  assert.match(h, /^[0-9a-f]{64}$/);
  assert.notStrictEqual(h, otp.hashCode('b'.repeat(32), '123456'), 'same code, different challenge -> different hash');
  assert.notStrictEqual(h, otp.hashCode('a'.repeat(32), '123457'));
  assert.ok(!h.includes('123456'));
  assert.strictEqual(otp.maskEmail('ahmed.khan@gmail.com'), 'ah***@gmail.com');
  assert.ok(!otp.maskEmail('ab@x.pk').includes('ab@'));
});

test('OTP email: code in body, expiry stated, no links or secrets', () => {
  const m = mail.otpEmail({ name: 'Ali', code: '482913', purpose: 'login', minutes: 5 });
  assert.ok(m.subject && m.text && m.html);
  assert.ok(m.text.includes('482913') && m.html.includes('482913'));
  assert.match(m.text, /5 minutes/);
  assert.ok(!/https?:\/\//.test(m.text), 'no links in the code email');
  const esc = mail.otpEmail({ name: '<b>x</b>', code: '000000', purpose: 'register', minutes: 5 });
  assert.ok(!esc.html.includes('<b>x</b>'), 'name is HTML-escaped');
});
