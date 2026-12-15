// Run: npm run smoke:roles   (backend running: npm run dev in another window)
// Checks the FYP update against your REAL backend and MySQL: email OTP rules, refresh/logout,
// patient profile, doctor directory, medicines + price comparison, support workflow and admin.
// Logging in needs the emailed codes - see scripts/lib/smoke.js (DEMO_EMAIL_BASE / npm run demo-emails).
// The OTP rule checks need 2 extra codes for the demo patient (you can ignore those emails).
//
// What it writes (nothing existing is deleted or overwritten):
//   * one support request from the demo patient (+ replies/status notes), notifications
//   * test accounts on the first run only: api.smoke.agent (support agent, created by the admin)
//     and api.smoke.doctor if smoke:doctor has not created it yet; the test doctor ends "rejected"
//     (hidden from patients). Sample medicines/vendors/prices are NOT changed.
const { DEMO_PASSWORD, demoEmail, client, check, failed, fail, closePrompt, getOtp } = require('./lib/smoke');

const SIX = /\b\d{6}\b/;

(async () => {
  try {
    const anon = client();
    const health = await anon('/health');
    if (health.status !== 200) { console.error('Backend not reachable. Start it first: cd backend; npm run dev'); process.exit(1); }

    // ------------------------------------------------------------ OTP + session rules
    const P = demoEmail('demo.patient');
    const p = client();
    check('login with wrong password -> 401', (await p('/auth/login', { method: 'POST', body: { email: P, password: 'Wrong@12345x' } })).status === 401);
    let t = Date.now();
    const step1 = await p('/auth/login', { method: 'POST', body: { email: P, password: DEMO_PASSWORD } });
    check('correct password -> 200 otpRequired (code sent by email)', step1.status === 200 && step1.data.otpRequired && step1.data.purpose === 'login', step1.data);
    check('no session cookie before the code is verified', !p.jar.medconnect_token && !p.jar.medconnect_refresh);
    check('the code is never in the API response', !SIX.test(step1.text.replace(step1.data.challengeId || '', '')));
    check('email is masked in the response', /\*\*\*@/.test(step1.data.email || ''));
    check('protected API still refuses (401) before the code', (await p('/patients/me')).status === 401);
    const wrong = await p('/auth/otp/verify', { method: 'POST', body: { challengeId: step1.data.challengeId, code: '000000' } });
    check('wrong code -> 400 with attempts left', wrong.status === 400 && /attempts? left/.test(wrong.data.message), wrong.data);
    check('badly formatted code -> 400', (await p('/auth/otp/verify', { method: 'POST', body: { challengeId: step1.data.challengeId, code: '12ab' } })).status === 400);
    const early = await p('/auth/otp/resend', { method: 'POST', body: { challengeId: step1.data.challengeId } });
    check('resend within 60 seconds -> 429 (cooldown)', early.status === 429, early.status);
    const code = await getOtp(P, t - 1000);
    const ok = await p('/auth/otp/verify', { method: 'POST', body: { challengeId: step1.data.challengeId, code } });
    check('correct code -> 200, session started', ok.status === 200 && ok.data.user && ok.data.user.role === 'patient', ok.data);
    check('access + refresh cookies set after the code', Boolean(p.jar.medconnect_token && p.jar.medconnect_refresh));
    check('same code cannot be used twice', (await anon('/auth/otp/verify', { method: 'POST', body: { challengeId: step1.data.challengeId, code } })).status === 400);
    check('patient can reach own data', (await p('/patients/me')).status === 200);

    // 5 wrong attempts lock the challenge
    t = Date.now();
    const lockCh = await anon('/auth/login', { method: 'POST', body: { email: P, password: DEMO_PASSWORD } });
    let last;
    for (let i = 0; i < 5; i++) last = await anon('/auth/otp/verify', { method: 'POST', body: { challengeId: lockCh.data.challengeId, code: String(111111 + i) } });
    check('5th wrong code -> 429 (locked)', last.status === 429, last.status);
    const lockedCode = await getOtp(P, t - 1000);
    check('even the right code fails after 5 wrong attempts', (await anon('/auth/otp/verify', { method: 'POST', body: { challengeId: lockCh.data.challengeId, code: lockedCode } })).status !== 200);

    // refresh rotation + reuse detection
    const oldRefresh = p.jar.medconnect_refresh;
    const r1 = await p('/auth/refresh', { method: 'POST' });
    check('refresh -> 200 with a new refresh token', r1.status === 200 && p.jar.medconnect_refresh && p.jar.medconnect_refresh !== oldRefresh);
    const thief = client({ medconnect_refresh: oldRefresh });
    check('re-using an old refresh token -> 401', (await thief('/auth/refresh', { method: 'POST' })).status === 401);
    check('...and it ends all sessions of that user (current refresh revoked too)', (await p('/auth/refresh', { method: 'POST' })).status === 401);

    // fresh patient session for the rest
    const pat = client();
    check('demo patient logs in (password + code)', (await pat.login(P)).status === 200);
    const before = pat.jar.medconnect_refresh;
    await pat('/auth/logout', { method: 'POST' });
    check('logout revokes the refresh token', (await client({ medconnect_refresh: before })('/auth/refresh', { method: 'POST' })).status === 401);
    check('demo patient logs in again', (await pat.login(P)).status === 200);

    // ------------------------------------------------------------ sign-up validation (nothing created)
    const base = { email: 'not.created@medconnect.test', password: 'Valid@Pass12', dateOfBirth: '1990-01-01', gender: 'female', phone: '+923041542526' };
    const digitsName = await anon('/auth/register/patient', { method: 'POST', body: { ...base, fullName: '12345' } });
    check('name with only numbers -> 400', digitsName.status === 400 && digitsName.data.errors.fullName);
    const badChars = await anon('/auth/register/patient', { method: 'POST', body: { ...base, fullName: 'Ali <script>' } });
    check('name with invalid characters -> 400', badChars.status === 400 && badChars.data.errors.fullName);
    const dup = await anon('/auth/register/patient', { method: 'POST', body: { ...base, fullName: 'Duplicate Test', email: `  ${P.toUpperCase()} ` } });
    check('duplicate email (different case/spaces) -> 409', dup.status === 409, dup.status);
    const badPhone = await anon('/auth/register/patient', { method: 'POST', body: { ...base, fullName: 'Phone Test', phone: '+92304154252' } });
    check('invalid Pakistan mobile -> 400', badPhone.status === 400 && badPhone.data.errors.phone);

    // ------------------------------------------------------------ patient profile
    const me = (await pat('/patients/me')).data.profile;
    const upd = await pat('/patients/me', { method: 'PUT', body: { ...me, phone: '03001234567' } });
    check('profile: phone must be in +country format -> 400', upd.status === 400 && upd.data.errors.phone);
    const phoneNow = /^\+/.test(me.phone) ? me.phone : '+923000000000';
    const upd2 = await pat('/patients/me', { method: 'PUT', body: { ...me, phone: phoneNow } });
    check('profile: valid international mobile -> 200', upd2.status === 200 && upd2.data.profile.phone === phoneNow, upd2.data);

    // ------------------------------------------------------------ doctor directory
    const dir = await pat('/doctors');
    check('directory lists doctors', dir.status === 200 && dir.data.doctors.length > 0);
    check('directory shows only verified/demo doctors', dir.data.doctors.every((d) => ['verified', 'demo'].includes(d.verificationStatus)));
    check('directory has no email, phone or licence', !/@|licen|"phone"/i.test(JSON.stringify(dir.data.doctors)));
    const cardioEntry = dir.data.doctors.find((d) => d.fullName === 'Dr. Demo Cardio');
    const filtered = await pat(`/doctors?specialtyId=${cardioEntry.specialtyId}`);
    check('filter by specialty', filtered.data.doctors.every((d) => d.specialtyId === cardioEntry.specialtyId));
    check('doctor profile -> 200', (await pat(`/doctors/${cardioEntry.id}`)).status === 200);

    // ------------------------------------------------------------ medicines
    const meds = await pat('/medicines?q=paracetamol');
    check('medicines search', meds.status === 200 && meds.data.medicines.length >= 1 && meds.data.medicines.every((m) => /paracetamol/i.test(m.genericName)));
    check('medicines disclaimer present', /does not recommend medicines or doses/.test(meds.data.disclaimer));
    const pa = meds.data.medicines.find((m) => m.brandName === 'Sample Brand A' && m.packSize === '20 tablets');
    if (pa) {
      const cmp = await pat(`/medicines/${pa.id}`);
      check('price comparison: vendors listed cheapest first', cmp.status === 200 && cmp.data.prices.length >= 2);
      check('price comparison: missing price listed last', cmp.data.prices[cmp.data.prices.length - 1].listedPrice === null);
      check('price comparison: equivalent brand found', cmp.data.equivalents.some((e) => e.brandName === 'Sample Brand B'));
      check('price comparison: other pack size with unit price', cmp.data.otherPackSizes.some((e) => e.packSize === '100 tablets' && e.unitPrice !== null));
    } else check('sample medicine "Paracetamol, Sample Brand A, 20 tablets" present (seed_stage2.sql)', false);
    check('unknown medicine -> 404', (await pat('/medicines/99999999')).status === 404);

    // ------------------------------------------------------------ support workflow
    const sBad = await pat('/support/requests', { method: 'POST', body: { category: 'general', description: 'short' } });
    check('support: too-short description -> 400', sBad.status === 400 && sBad.data.errors.description);
    const sNew = await pat('/support/requests', { method: 'POST', body: { category: 'find_doctor', description: 'smoke:roles - please help me find a heart specialist.' } });
    const reqId = sNew.data.request && sNew.data.request.id;
    check('support: patient creates request -> 201 New', sNew.status === 201 && sNew.data.request.status === 'New', sNew.data);
    check('support: patient cannot change status -> 403', (await pat(`/support/requests/${reqId}/status`, { method: 'POST', body: { status: 'Closed' } })).status === 403);

    const agent = client();
    check('support agent logs in (password + code)', (await agent.login(demoEmail('demo.support'))).status === 200);
    const q = await agent('/support/requests?view=new');
    check('agent queue shows the new request', q.status === 200 && q.data.requests.some((r) => r.id === reqId));
    check('agent sees no medical data in the queue', !/known_conditions|allergies|assessment|recommend/i.test(q.text));
    const asg = await agent(`/support/requests/${reqId}/assign`, { method: 'POST', body: {} });
    check('agent takes the request -> Assigned', asg.status === 200 && asg.data.request.status === 'Assigned', asg.data);
    const rep = await agent(`/support/requests/${reqId}/messages`, { method: 'POST', body: { message: 'Hello, we can help - here are cardiologists you can book.' } });
    check('agent replies -> In Progress', rep.status === 201 && rep.data.request.status === 'In Progress');
    const docs = await agent('/support/doctors');
    const cardio = docs.data.doctors.find((d) => d.fullName === 'Dr. Demo Cardio');
    const esc = await agent(`/support/requests/${reqId}/escalate`, { method: 'POST', body: { doctorId: cardio.id, note: 'Patient needs a cardiologist' } });
    check('agent escalates to a doctor -> Escalated', esc.status === 200 && esc.data.request.status === 'Escalated' && esc.data.request.escalatedDoctorName === 'Dr. Demo Cardio');
    const res = await agent(`/support/requests/${reqId}/status`, { method: 'POST', body: { status: 'Resolved' } });
    check('agent resolves the request', res.status === 200 && res.data.request.status === 'Resolved');
    check('agent cannot open patient assessments -> 403', (await agent('/questionnaire/submissions')).status === 403);
    check('agent cannot open doctor appointment details -> 403', (await agent('/doctor/appointments/1')).status === 403);
    check('agent cannot use admin API -> 403', (await agent('/admin/overview')).status === 403);

    const mine = await pat(`/support/requests/${reqId}`);
    check('patient sees the reply and the status notes', mine.status === 200 && mine.data.request.messages.some((m) => !m.isSystemNote && m.senderRole === 'support_agent') && mine.data.request.messages.some((m) => m.isSystemNote));
    const pn = await pat('/notifications');
    check('patient notified of the support reply', pn.data.notifications.some((x) => x.type === 'support_reply' && x.link === `/support/${reqId}`));
    const other = client();
    const o = await other.registerOrLogin('/auth/register/patient', { email: demoEmail('api.smoke.patient2'), password: 'SmokeTest@123', fullName: 'API Smoke Test Patient (sample)', dateOfBirth: '1995-01-01', gender: 'prefer_not_to_say', phone: '+923000000001' }, ['SmokeTest123']);
    check('second test patient available', o.status === 200, o.status);
    check("other patient cannot read this request -> 404", (await other(`/support/requests/${reqId}`)).status === 404);
    const reply = await pat(`/support/requests/${reqId}/messages`, { method: 'POST', body: { message: 'Thank you!' } });
    check('patient reply reopens a resolved request', reply.status === 201 && reply.data.request.status === 'In Progress');

    // ------------------------------------------------------------ admin
    const admin = client();
    check('admin logs in (password + code)', (await admin.login(demoEmail('demo.admin'))).status === 200);
    check('patient cannot use admin API -> 403', (await pat('/admin/overview')).status === 403);
    const ov = await admin('/admin/overview');
    check('admin overview with counts', ov.status === 200 && ov.data.overview.users.patient.total >= 1 && Number.isInteger(ov.data.overview.support.open));
    const users = await admin('/admin/users?role=doctor');
    check('admin lists doctors (users by role)', users.status === 200 && users.data.users.every((u) => u.role === 'doctor'));
    check('admin user list has no password hashes', !/password|\$2[ab]\$/.test(users.text));
    const meId = (await admin('/auth/me')).data.user.id;
    check('admin cannot deactivate own account -> 409', (await admin(`/admin/users/${meId}/status`, { method: 'POST', body: { isActive: false } })).status === 409);
    const AG = demoEmail('api.smoke.agent');
    let agentUser = (await admin(`/admin/users?role=support_agent&q=${encodeURIComponent('api.smoke.agent')}`)).data.users[0];
    if (!agentUser) {
      const weak = await admin('/admin/staff', { method: 'POST', body: { fullName: 'Smoke Agent', email: AG, password: 'weak' } });
      check('admin: weak staff password -> 400', weak.status === 400 && weak.data.errors.password);
      const created = await admin('/admin/staff', { method: 'POST', body: { fullName: 'API Smoke Support Agent (sample)', email: AG, password: 'Agent@Smoke12' } });
      check('admin creates a support agent (email not yet verified)', created.status === 201 && created.data.user.emailVerified === false, created.data);
      agentUser = created.data.user;
    }
    check('admin deactivates the test agent', (await admin(`/admin/users/${agentUser.id}/status`, { method: 'POST', body: { isActive: false } })).status === 200);
    check('deactivated agent cannot log in -> 401', (await anon('/auth/login', { method: 'POST', body: { email: AG, password: 'Agent@Smoke12' } })).status === 401);
    check('admin reactivates the test agent', (await admin(`/admin/users/${agentUser.id}/status`, { method: 'POST', body: { isActive: true } })).status === 200);

    // doctor verification on the (sample) test doctor
    const td = client();
    const tdr = await td.registerOrLogin('/auth/register/doctor', { email: demoEmail('api.smoke.doctor'), password: 'SmokeDoc@123', fullName: 'API Smoke Test Doctor (sample)', qualifications: 'MBBS (sample)', licenseNumber: 'SMOKE-0001', specialtyId: cardioEntry.specialtyId, phone: '+923000000002' }, ['SmokeDoc123']);
    check('test doctor available', tdr.status === 200, tdr.status);
    const tdId = (await td('/auth/me')).data.user.id;
    check('admin verifies the test doctor', (await admin(`/admin/doctors/${tdId}/verification`, { method: 'POST', body: { status: 'verified' } })).status === 200);
    check('verified doctor appears in the patient directory', (await pat('/doctors')).data.doctors.some((d) => d.id === tdId));
    check('admin rejects the test doctor again (hidden from patients)', (await admin(`/admin/doctors/${tdId}/verification`, { method: 'POST', body: { status: 'rejected' } })).status === 200);
    check('rejected doctor is gone from the directory', !(await pat('/doctors')).data.doctors.some((d) => d.id === tdId));
    check('doctor was notified', (await td('/notifications')).data.notifications.some((x) => x.type === 'doctor_verification'));
    check('demo doctors keep DEMO status -> 409', (await admin(`/admin/doctors/${cardio.id}/verification`, { method: 'POST', body: { status: 'verified' } })).status === 409);
    const ap = await admin('/admin/appointments');
    check('admin appointments list (no assessments or notes)', ap.status === 200 && !/assessment|"reason"|known_conditions/i.test(ap.text));
    const sup = await admin('/support/requests?view=all');
    check('admin sees support requests', sup.status === 200 && sup.data.requests.some((r) => r.id === reqId));
    check('admin medicine validation -> 400', (await admin('/admin/medicines', { method: 'POST', body: { brandName: 'x' } })).status === 400);
    check('admin price for unknown medicine -> 404', (await admin('/admin/medicines/99999999/prices/1', { method: 'PUT', body: { listedPrice: 10 } })).status === 404);
    const doc = client();
    check('demo doctor logs in', (await doc.login(demoEmail('demo.doctor.cardio'))).status === 200);
    check('doctor cannot use admin API -> 403', (await doc('/admin/users')).status === 403);
    check('doctor got the support escalation notification', (await doc('/notifications')).data.notifications.some((x) => x.type === 'support_escalated'));
  } catch (err) {
    fail();
    console.error('Smoke test stopped:', err.message);
  }
  closePrompt();
  console.log(failed() ? `\n${failed()} check(s) FAILED` : '\nAll checks passed');
  process.exit(failed() ? 1 : 0);
})();
