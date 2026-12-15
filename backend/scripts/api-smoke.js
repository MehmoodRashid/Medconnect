// Run: npm run smoke:api   (with the backend already running: npm run dev in another window)
// End-to-end checks of the symptom-checker API against your REAL backend and MySQL.
//
// What it writes to your database (nothing is deleted or changed):
//   * a few questionnaire_submissions / questionnaire_responses rows for the demo patient
//   * ONE extra test patient, api.smoke.patient2@medconnect.test (created on the first run
//     only), used to prove that one patient cannot read another patient's assessment
// Needs: npm run seed-demo (demo patient + demo doctors), Node 18+.
// Logging in needs the emailed code: see scripts/lib/smoke.js (DEMO_EMAIL_BASE / npm run demo-emails).
const { BASE, DEMO_PASSWORD, demoEmail, client, check, failed, fail, closePrompt } = require('./lib/smoke');
const PATIENT = { email: demoEmail('demo.patient'), password: DEMO_PASSWORD };
const DOCTOR = { email: demoEmail('demo.doctor.general'), password: DEMO_PASSWORD };
const PATIENT2 = {
  email: demoEmail('api.smoke.patient2'), password: 'SmokeTest@123',
  fullName: 'API Smoke Test Patient (sample)', dateOfBirth: '1995-01-01', gender: 'prefer_not_to_say', phone: '+923000000001',
};
// Password used by earlier versions of this script (before the 10-character policy). If the
// test patient was created back then, it still logs in with this one.
const PATIENT2_OLD_PASSWORD = 'SmokeTest123';

const chestAnswers = {
  hasPain: true, painAreas: ['chest'], symptoms: ['palpitations'],
  duration: '1_to_7_days', severity: 'moderate', redFlags: { rf_chest_pain: 'no' },
  mainConcern: 'API smoke test - sample answers',
};

(async () => {
  try {
    const health = await fetch(`${BASE}/health`).then((r) => r.json()).catch(() => null);
    if (!health || health.database !== 'connected') {
      console.error(`Backend not reachable at ${BASE}. Start it first: cd backend; npm run dev`);
      process.exit(1);
    }
    check('health: database connected', true);

    // ---- logged out
    const anon = client();
    check('logged out: GET /questionnaire -> 401', (await anon('/questionnaire')).status === 401);
    check('logged out: POST /questionnaire/submissions -> 401', (await anon('/questionnaire/submissions', { method: 'POST', body: chestAnswers })).status === 401);
    check('logged out: GET /questionnaire/submissions/1 -> 401', (await anon('/questionnaire/submissions/1')).status === 401);

    // ---- doctor is not allowed to use the patient questionnaire
    const doc = client();
    const dl = await doc.login(DOCTOR.email, DOCTOR.password);
    check('demo doctor can log in', dl.status === 200, dl.status);
    check('doctor: GET /questionnaire -> 403', (await doc('/questionnaire')).status === 403);

    // ---- patient
    const pat = client();
    const pl = await pat.login(PATIENT.email, PATIENT.password);
    check('demo patient can log in', pl.status === 200, `${pl.status} - run npm run seed-demo first?`);
    if (pl.status !== 200) throw new Error('cannot continue without the demo patient');

    const q = await pat('/questionnaire');
    check('patient: GET /questionnaire -> 200 with 12 symptom groups', q.status === 200 && q.data.questionnaire.symptomGroups.length === 12, q.status);

    const empty = await pat('/questionnaire/submissions', { method: 'POST', body: {} });
    check('empty answers -> 400 with field errors', empty.status === 400 && empty.data.errors && empty.data.errors.duration, empty.status);

    const invalid = await pat('/questionnaire/submissions', { method: 'POST', body: { ...chestAnswers, painAreas: ['moon'] } });
    check('unknown option -> 400', invalid.status === 400 && invalid.data.errors.painAreas, invalid.status);

    const noFollowUp = await pat('/questionnaire/submissions', { method: 'POST', body: { ...chestAnswers, redFlags: {} } });
    check('missing follow-up answer -> 400', noFollowUp.status === 400 && noFollowUp.data.errors.redFlags, noFollowUp.status);

    const valid = await pat('/questionnaire/submissions', { method: 'POST', body: chestAnswers });
    const a = valid.data.assessment || {};
    check('valid answers -> 201', valid.status === 201, `${valid.status} ${valid.text.slice(0, 200)}`);
    check('Cardiology is the first recommendation', a.recommendations && a.recommendations[0] && a.recommendations[0].specialty.name === 'Cardiology');
    check('each recommendation has explanations', (a.recommendations || []).every((r) => r.reasons.length > 0 && r.reasons[0].explanation));
    const allDoctors = [...(a.recommendations || []).flatMap((r) => r.doctors), ...((a.fallback && a.fallback.doctors) || [])];
    check('doctors are returned for Cardiology (demo data)', a.recommendations && a.recommendations[0].doctors.length > 0);
    check('no unverified/rejected doctor is shown', allDoctors.every((d) => ['verified', 'demo'].includes(d.verificationStatus)));
    check('demo doctors are labelled as demo', allDoctors.filter((d) => d.verificationStatus === 'demo').every((d) => d.isDemo && /DEMO/.test(d.verificationLabel)));
    check('response contains no email, password hash or licence number', !/@medconnect\.test|password|\$2[ab]\$|license/i.test(valid.text));
    check('no confidence percentage or internal score is exposed', !/"score"|%/.test(JSON.stringify(a.recommendations || [])));

    const unmatched = await pat('/questionnaire/submissions', {
      method: 'POST', body: { hasPain: false, otherSymptoms: 'API smoke test - something not in the list', duration: 'under_1_day', severity: 'mild' },
    });
    const u = unmatched.data.assessment || {};
    check('unmatched input -> 201 with no specialty invented', unmatched.status === 201 && u.confidence === 'none' && u.recommendations.length === 0, unmatched.status);
    check('unmatched input -> General Physician fallback, clearly separate', u.fallback && u.fallback.specialty.name === 'General Physician');
    check('pending (unverified) doctor not in General Physician list', u.fallback && u.fallback.doctors.every((d) => !/Pending Verification/.test(d.fullName)));

    const emergency = await pat('/questionnaire/submissions', { method: 'POST', body: { ...chestAnswers, redFlags: { rf_chest_pain: 'yes' } } });
    check('red-flag "yes" -> emergency guidance', emergency.status === 201 && emergency.data.assessment.safety.level === 'emergency', emergency.status);

    const own = await pat(`/questionnaire/submissions/${a.id}`);
    check('patient can re-open own assessment', own.status === 200 && own.data.assessment.id === a.id, own.status);
    check('re-opened assessment includes the answers summary', own.status === 200 && own.data.assessment.answers.painAreas.includes('Chest'));
    const list = await pat('/questionnaire/submissions');
    check('assessment list includes the new assessment', list.status === 200 && list.data.assessments.some((x) => x.id === a.id), list.status);
    check('non-existent id -> 404', (await pat('/questionnaire/submissions/999999999')).status === 404);
    check('non-numeric id -> 404', (await pat('/questionnaire/submissions/abc')).status === 404);

    // ---- a second patient must not see the first patient's assessment
    const p2 = client();
    // sign-up rules (nothing is created by these, they are rejected)
    const weak = await anon('/auth/register/patient', { method: 'POST', body: { ...PATIENT2, email: 'weak.pw@medconnect.test', password: 'Password1' } });
    check('sign-up: weak password -> 400 errors.password', weak.status === 400 && weak.data.errors && weak.data.errors.password, weak.status);
    const badPhone = await anon('/auth/register/patient', { method: 'POST', body: { ...PATIENT2, email: 'bad.phone@medconnect.test', phone: '0300-0000001' } });
    check('sign-up: phone without +country code -> 400 errors.phone', badPhone.status === 400 && badPhone.data.errors && badPhone.data.errors.phone, badPhone.status);
    const badPk = await anon('/auth/register/patient', { method: 'POST', body: { ...PATIENT2, email: 'bad.phone@medconnect.test', phone: '+924000000001' } });
    check('sign-up: invalid Pakistan mobile -> 400 errors.phone', badPk.status === 400 && badPk.data.errors && badPk.data.errors.phone, badPk.status);

    const r2 = await p2.registerOrLogin('/auth/register/patient', PATIENT2, [PATIENT2_OLD_PASSWORD]);
    if (r2.created) {
      const me2 = await p2('/patients/me');
      check('sign-up stores the mobile number in +92 format', me2.data.profile && me2.data.profile.phone === '+923000000001', me2.data.profile && me2.data.profile.phone);
    }
    check('second test patient available', r2.status === 200, r2.status);
    check("other patient's assessment -> 404", (await p2(`/questionnaire/submissions/${a.id}`)).status === 404);
    const l2 = await p2('/questionnaire/submissions');
    check("other patient's list does not include it", l2.status === 200 && !l2.data.assessments.some((x) => x.id === a.id));

    // ---- Stage 1 still works
    check('Stage 1: GET /patients/me still works', (await pat('/patients/me')).status === 200);
    await pat('/auth/logout', { method: 'POST' });
    check('after logout -> 401', (await pat('/questionnaire')).status === 401);
  } catch (err) {
    fail();
    console.error('Smoke test stopped:', err.message);
  }
  closePrompt();
  console.log(failed() ? `\n${failed()} check(s) FAILED` : '\nAll checks passed');
  process.exit(failed() ? 1 : 0);
})();
