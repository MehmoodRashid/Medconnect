// Run: npm test   (no database or email needed: the pool and the mail transport are replaced by fakes)
// Sign-up must answer with an error, not stop the server, when the database is unavailable, and
// every emailed code must go to the user who asked for it.
const test = require('node:test');
const assert = require('node:assert');
const nodemailer = require('nodemailer');

for (const [k, val] of Object.entries({ DB_HOST: 'localhost', DB_USER: 'test', DB_NAME: 'medconnect_test', JWT_SECRET: 'unit-test-only-secret-0123456789abcdef' })) {
  if (!process.env[k]) process.env[k] = val;
}
// Always fake mail settings and a fake transport here, even when a real .env exists.
Object.assign(process.env, { MAIL_FROM: 'sender@example.com', SMTP_HOST: 'smtp.invalid', SMTP_USERNAME: 'test', SMTP_PASSWORD: 'test' });
const sent = [];
nodemailer.createTransport = () => ({ sendMail: async (m) => { sent.push(m); return { messageId: 'test' }; } });

const dbDown = async () => { throw Object.assign(new Error('database is down (test)'), { code: 'ECONNREFUSED' }); };
const db = { getConnection: dbDown, query: dbDown };
const dbPath = require.resolve('./src/config/db');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: db };
const app = require('./src/app');

const patient = {
  fullName: 'Test Patient', email: 'test@example.com', password: 'Passw0rd!OK',
  dateOfBirth: '2000-01-31', gender: 'female', phone: '+923001234567',
};
const doctor = {
  fullName: 'Dr. Test', email: 'doc@example.com', password: 'Passw0rd!OK', specialtyId: 3,
  qualifications: 'MBBS', licenseNumber: 'PMDC-12345', experienceYears: 5, phone: '+923001234567',
};

// Starts the real app on a free port and returns post(path, body) -> { status, data }.
async function startApp(t) {
  const server = app.listen(0);
  t.after(() => server.close());
  await new Promise((resolve) => { server.once('listening', resolve); });
  return async (path, body) => {
    const res = await fetch(`http://localhost:${server.address().port}/api/auth${path}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    });
    return { status: res.status, data: await res.json() };
  };
}

for (const [role, body] of [['patient', patient], ['doctor', doctor]]) {
  test(`${role} sign-up answers 500 when the database is unavailable`, async (t) => {
    t.mock.method(console, 'error', () => {}); // the error handler logs the expected failure
    const post = await startApp(t);
    const res = await post(`/register/${role}`, body);
    assert.strictEqual(res.status, 500);
    assert.deepStrictEqual(res.data, { message: 'Something went wrong. Please try again.' });
  });
}

test('sign-up, login and resend codes go to the requesting user, not to another member or the sender', async (t) => {
  // Just enough of a database for these routes: accounts and code challenges in memory.
  const users = [];
  const challenges = [];
  const query = async (sql, p) => {
    if (sql.includes('INSERT INTO users')) { users.push({ id: users.length + 1, email: p[0], password_hash: p[1] }); return [{ insertId: users.length }]; }
    if (sql.includes('INSERT INTO auth_otps')) { challenges.push({ id: p[0], userId: p[1], purpose: p[2] }); return [{ insertId: challenges.length }]; }
    if (sql.includes('FROM auth_otps')) {
      const c = challenges.find((x) => x.id === p[0]);
      return [[{ id: 1, userId: c.userId, purpose: c.purpose, email: users[c.userId - 1].email, fullName: 'Test', isActive: 1, live: 1, sinceSent: 61, sendCount: 1 }]];
    }
    if (sql.includes('WHERE email = ?')) return [users.filter((u) => u.email === p[0]).map((u) => ({ ...u, is_active: 1, verifiedAt: '2026-01-01' }))];
    if (sql.includes('WHERE u.id = ?')) return [users.filter((u) => u.id === p[0])];
    return [{ affectedRows: 1 }];
  };
  t.mock.method(db, 'query', query);
  t.mock.method(db, 'getConnection', async () => ({ query, beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, release() {} }));
  const post = await startApp(t);
  const members = ['bscs2380227@szabist.pk', 'bsse2380237@szabist.pk'];
  const lastMail = () => { const m = sent.at(-1); return { count: sent.length, to: m.to, from: m.from.address }; };
  const expectMail = (count, to) => assert.deepStrictEqual(lastMail(), { count, to, from: 'sender@example.com' });

  // Both accounts exist before anyone logs in, so a mix-up between them would be visible.
  let count = 0;
  for (const email of members) {
    assert.strictEqual((await post('/register/patient', { ...patient, email })).status, 201);
    expectMail(++count, email);
  }
  for (const email of members) {
    const login = await post('/login', { email, password: patient.password });
    assert.strictEqual(login.status, 200);
    expectMail(++count, email);
    assert.strictEqual((await post('/otp/resend', { challengeId: login.data.challengeId })).status, 200);
    expectMail(++count, email);
  }
});
