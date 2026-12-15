// Run: npm test   (no database needed)
// Tests the questionnaire definition, answer validation, the rule engine (using the REAL
// rules from database/seed_stage2.sql) and the service layer against a fake database.
const test = require('node:test');
const assert = require('node:assert');
const def = require('./src/questionnaire/definition');
const { validateQuestionnaire } = require('./src/utils/questionnaireValidator');
const engine = require('./src/services/recommendationEngine');
const service = require('./src/services/questionnaireService');
const { loadRules, loadSpecialties } = require('./testing/seedRules');

const RULES = loadRules();
const SPECIALTIES = loadSpecialties();
const spec = (name) => SPECIALTIES.find((s) => s.name === name);
const GP = { id: spec('General Physician').id, name: 'General Physician', description: spec('General Physician').description };

// A complete, valid answer set; tests override parts of it.
const base = (over = {}) => ({
  hasPain: false, painAreas: [], symptoms: [], otherSymptoms: null, history: [],
  mainConcern: null, duration: '1_to_7_days', severity: 'mild', redFlags: {}, ...over,
});
const run = (over) => engine.recommend(base(over), RULES, GP);
const names = (r) => r.recommendations.map((x) => x.specialty.name);

// ------------------------------------------------------------ definition <-> rules

test('every questionnaire option has at least one rule, and every rule is reachable', () => {
  const ruleKeys = new Set(RULES.map((r) => (r.symptomKey === 'pain' ? `pain:${r.bodyArea}` : r.symptomKey)));
  const defKeys = new Set([
    ...def.PAIN_AREAS.map((p) => `pain:${p.key}`),
    ...def.SYMPTOM_GROUPS.flatMap((g) => g.symptoms.map((s) => s.key)),
    ...def.HISTORY.map((h) => h.key),
  ]);
  for (const k of defKeys) assert.ok(ruleKeys.has(k), `no rule for questionnaire option ${k}`);
  for (const k of ruleKeys) assert.ok(defKeys.has(k), `rule ${k} cannot be selected in the questionnaire`);
});

test('follow-up triggers and alert symptoms refer to real options', () => {
  const pain = new Set(def.PAIN_AREAS.map((p) => p.key));
  const sym = new Set(def.SYMPTOM_GROUPS.flatMap((g) => g.symptoms.map((s) => s.key)));
  for (const q of def.RED_FLAG_QUESTIONS) {
    for (const k of q.triggers.painAreas || []) assert.ok(pain.has(k), k);
    for (const k of q.triggers.symptoms || []) assert.ok(sym.has(k), k);
  }
  for (const a of def.ALERT_SYMPTOMS) assert.ok(sym.has(a.key), a.key);
  assert.ok(spec(def.FALLBACK_SPECIALTY), 'fallback specialty exists');
});

test('public definition contains no rule weights and includes the disclaimer', () => {
  const json = JSON.stringify(def.publicDefinition());
  assert.ok(!json.includes('"weight":'), 'rule weights must stay on the server');
  assert.ok(json.includes('not a diagnosis'));
});

// ------------------------------------------------------------ validation

const validBody = (over = {}) => ({ hasPain: true, painAreas: ['back'], symptoms: [], duration: '1_to_4_weeks', severity: 'moderate', ...over });

test('valid answers pass and are normalized', () => {
  const { errors, value } = validateQuestionnaire(validBody({ symptoms: ['cough', 'cough'], otherSymptoms: '  sore back \u0007 ', history: ['history_asthma'] }));
  assert.deepStrictEqual(errors, {});
  assert.deepStrictEqual(value.symptoms, ['cough']);
  assert.strictEqual(value.otherSymptoms, 'sore back');
  assert.deepStrictEqual(value.history, ['history_asthma']);
});

test('non-object, empty and array bodies are rejected', () => {
  for (const b of [null, undefined, 'x', [], 42]) assert.ok(validateQuestionnaire(b).errors.form, String(b));
  const { errors } = validateQuestionnaire({});
  for (const k of ['hasPain', 'symptoms', 'duration', 'severity']) assert.ok(errors[k], k);
});

test('pain answers must be consistent', () => {
  assert.ok(validateQuestionnaire(validBody({ painAreas: [] })).errors.painAreas);
  assert.ok(validateQuestionnaire(validBody({ hasPain: false })).errors.painAreas);
  assert.ok(validateQuestionnaire(validBody({ hasPain: 'yes' })).errors.hasPain);
});

test('unknown, wrongly typed and injected option keys are rejected', () => {
  assert.ok(validateQuestionnaire(validBody({ painAreas: ['brain'] })).errors.painAreas);
  assert.ok(validateQuestionnaire(validBody({ symptoms: "fever'; DROP TABLE users;--" })).errors.symptoms);
  assert.ok(validateQuestionnaire(validBody({ symptoms: [1, 2] })).errors.symptoms);
  assert.ok(validateQuestionnaire(validBody({ history: ['history_cancer'] })).errors.history);
  assert.ok(validateQuestionnaire(validBody({ duration: 'forever' })).errors.duration);
  assert.ok(validateQuestionnaire(validBody({ severity: 10 })).errors.severity);
});

test('free text alone is accepted; nothing at all is not', () => {
  assert.deepStrictEqual(validateQuestionnaire(validBody({ hasPain: false, painAreas: [], otherSymptoms: 'Something odd' })).errors, {});
  assert.ok(validateQuestionnaire(validBody({ hasPain: false, painAreas: [], otherSymptoms: '   ' })).errors.symptoms);
});

test('text length limits are enforced', () => {
  assert.ok(validateQuestionnaire(validBody({ otherSymptoms: 'x'.repeat(501) })).errors.otherSymptoms);
  assert.ok(validateQuestionnaire(validBody({ mainConcern: 'x'.repeat(256) })).errors.mainConcern);
  assert.ok(validateQuestionnaire(validBody({ mainConcern: 5 })).errors.mainConcern);
});

test('follow-up questions are required only when triggered', () => {
  const chest = validBody({ painAreas: ['chest'] });
  const r1 = validateQuestionnaire(chest);
  assert.ok(r1.errors.redFlags);
  assert.deepStrictEqual(r1.errors.redFlagKeys, ['rf_chest_pain']);
  assert.deepStrictEqual(validateQuestionnaire({ ...chest, redFlags: { rf_chest_pain: 'no' } }).errors, {});
  assert.ok(validateQuestionnaire({ ...chest, redFlags: { rf_chest_pain: 'maybe' } }).errors.redFlags);
  // answer to an untriggered question is dropped, unknown question is rejected
  const { errors, value } = validateQuestionnaire(validBody({ redFlags: { rf_fever: 'yes' } }));
  assert.deepStrictEqual(errors, {});
  assert.deepStrictEqual(value.redFlags, {});
  assert.ok(validateQuestionnaire(validBody({ redFlags: { rf_made_up: 'no' } })).errors.redFlags);
  assert.ok(validateQuestionnaire(validBody({ redFlags: ['no'] })).errors.redFlags);
});

// ------------------------------------------------------------ engine

test('chest pain points clearly to Cardiology with an explanation', () => {
  const r = run({ hasPain: true, painAreas: ['chest'] });
  assert.strictEqual(names(r)[0], 'Cardiology');
  assert.strictEqual(r.confidence, 'clear');
  assert.strictEqual(r.fallback, null);
  assert.ok(r.recommendations[0].reasons[0].explanation.includes('cardiologist'));
  assert.strictEqual(r.recommendations[0].reasons[0].finding, 'Pain: Chest');
});

test('several breathing symptoms add up to Pulmonology', () => {
  const r = run({ symptoms: ['shortness_of_breath', 'wheezing', 'cough'] });
  assert.strictEqual(names(r)[0], 'Pulmonology');
  assert.strictEqual(r.recommendations[0].reasons.length, 3);
});

test('a single weak symptom gives "low" and a labelled General Physician fallback', () => {
  const r = run({ symptoms: ['dizziness'] });
  assert.strictEqual(r.confidence, 'low');
  assert.strictEqual(names(r)[0], 'Neurology');
  assert.strictEqual(r.fallback.specialty.name, 'General Physician');
});

test('fallback is not repeated when General Physician is already recommended', () => {
  const r = run({ symptoms: ['fever'] });
  assert.strictEqual(names(r)[0], 'General Physician');
  assert.strictEqual(r.fallback, null);
});

test('evidence for two specialties is reported as "mixed"', () => {
  const r = run({ symptoms: ['palpitations', 'skin_rash'] });
  assert.strictEqual(r.confidence, 'mixed');
  assert.deepStrictEqual(new Set(names(r)), new Set(['Cardiology', 'Dermatology']));
});

test('at most three specialties are recommended', () => {
  const r = run({ hasPain: true, painAreas: ['pelvis'], symptoms: ['frequent_urination', 'irregular_periods', 'excessive_thirst'] });
  assert.ok(r.recommendations.length <= 3);
});

test('unmatched input does not invent a recommendation', () => {
  const r = run({ otherSymptoms: 'my toe feels odd' });
  assert.strictEqual(r.confidence, 'none');
  assert.deepStrictEqual(r.recommendations, []);
  assert.strictEqual(r.fallback.specialty.name, 'General Physician');
  assert.ok(r.otherSymptomsNote);
  // a selected symptom whose rules are deactivated/missing is listed as unmatched
  const noCoughRules = RULES.filter((x) => x.symptomKey !== 'cough');
  const r2 = engine.recommend(base({ symptoms: ['cough'] }), noCoughRules, GP);
  assert.deepStrictEqual(r2.unmatched, ['Cough']);
  assert.strictEqual(r2.confidence, 'none');
  // empty rule table, no fallback available
  const r3 = engine.recommend(base({ symptoms: ['cough'] }), [], null);
  assert.strictEqual(r3.fallback, null);
  assert.deepStrictEqual(r3.recommendations, []);
});

test('body_area must match: back pain does not trigger flank/urology rules', () => {
  const r = run({ hasPain: true, painAreas: ['back'] });
  assert.deepStrictEqual(names(r), ['Orthopedics']);
});

// ------------------------------------------------------------ safety

test('safety screening: none, urgent, emergency and crisis', () => {
  assert.strictEqual(engine.evaluateSafety(base({ symptoms: ['cough'] })).level, null);
  assert.strictEqual(engine.evaluateSafety(base({ severity: 'severe' })).level, 'urgent');
  assert.strictEqual(engine.evaluateSafety(base({ symptoms: ['seizure'] })).level, 'urgent');
  assert.strictEqual(engine.evaluateSafety(base({ symptoms: ['one_sided_weakness'] })).level, 'emergency');
  assert.strictEqual(engine.evaluateSafety(base({ redFlags: { rf_chest_pain: 'yes' } })).level, 'emergency');
  assert.strictEqual(engine.evaluateSafety(base({ redFlags: { rf_chest_pain: 'unsure' } })).level, 'urgent');
  const crisis = engine.evaluateSafety(base({ symptoms: ['self_harm_thoughts'] }));
  assert.strictEqual(crisis.crisis, true);
  assert.strictEqual(crisis.level, 'emergency');
  assert.ok(crisis.crisisGuidance.includes('1122'));
  // emergency outranks urgent
  assert.strictEqual(engine.evaluateSafety(base({ severity: 'severe', symptoms: ['one_sided_weakness'] })).level, 'emergency');
});

test('main complaint text is built from answers and fits VARCHAR(255)', () => {
  assert.strictEqual(engine.mainComplaintText(base({ mainConcern: 'Back hurts' })), 'Back hurts');
  assert.strictEqual(engine.mainComplaintText(base({ symptoms: ['cough'] })), 'Cough');
  const all = def.SYMPTOM_GROUPS.flatMap((g) => g.symptoms.map((s) => s.key));
  assert.ok(engine.mainComplaintText(base({ symptoms: all })).length <= 255);
});

// ------------------------------------------------------------ service with a fake database

function fakeDb({ doctors = [], submission = null, failOn = null } = {}) {
  const calls = [];
  const state = { committed: false, rolledBack: false, released: false, stored: null, responses: null };
  const query = async (sql, params = []) => {
    calls.push({ sql, params });
    if (failOn && sql.includes(failOn)) throw new Error('fake failure');
    if (sql.includes('FROM symptom_specialty_rules')) return [RULES];
    if (sql.includes('FROM specialties WHERE name')) return [[GP]];
    if (sql.includes('INSERT INTO questionnaire_submissions')) { state.stored = params; return [{ insertId: 77 }]; }
    if (sql.includes('INSERT INTO questionnaire_responses')) { state.responses = params[0]; return [{}]; }
    if (sql.includes('FROM questionnaire_submissions') && sql.includes('WHERE id = ?')) {
      if (submission) return [[submission]];
      if (state.stored && params[0] === 77 && params[1] === state.stored[0]) {
        return [[{ id: 77, createdAt: '2026-10-23 10:00:00', mainComplaint: state.stored[1], details: state.stored[4] }]];
      }
      return [[]];
    }
    if (sql.includes('FROM questionnaire_responses')) {
      return [(state.responses || []).map(([, k, v]) => ({ questionKey: k, answerValue: v }))];
    }
    if (sql.includes('FROM doctor_profiles')) return [doctors];
    return [[]];
  };
  const conn = {
    query,
    beginTransaction: async () => {},
    commit: async () => { state.committed = true; },
    rollback: async () => { state.rolledBack = true; },
    release: () => { state.released = true; },
  };
  return { query, getConnection: async () => conn, calls, state };
}

const cardio = spec('Cardiology').id;
const fakeDoctors = [
  { id: 5, fullName: 'Dr. Demo Cardio', specialtyId: cardio, qualifications: 'DEMO', experienceYears: 12, verificationStatus: 'demo', nextAvailable: '2026-10-24 10:00:00', openSlots: 4, email: 'leak@example.com' },
  { id: 6, fullName: 'Dr. Pending', specialtyId: cardio, qualifications: 'x', experienceYears: 1, verificationStatus: 'unverified', nextAvailable: null, openSlots: 0 },
];

test('createAssessment saves in a transaction and returns a safe response', async () => {
  const db = fakeDb({ doctors: fakeDoctors });
  const answers = validateQuestionnaire(validBody({ painAreas: ['chest'], redFlags: { rf_chest_pain: 'no' } })).value;
  const a = await service.createAssessment(db, 42, answers);

  assert.strictEqual(db.state.committed, true);
  assert.strictEqual(db.state.released, true);
  const [patientId, complaint, emergency, topId, detailsJson] = db.state.stored;
  assert.strictEqual(patientId, 42);
  assert.strictEqual(complaint, 'Pain: Chest');
  assert.strictEqual(emergency, 0);
  assert.strictEqual(topId, cardio);
  assert.strictEqual(JSON.parse(detailsJson).engineVersion, 'rules-v1');
  assert.strictEqual(db.state.responses.length, 9);
  for (const row of db.state.responses) JSON.parse(row[2]); // every answer_value is valid JSON

  assert.strictEqual(a.id, 77);
  assert.strictEqual(a.recommendations[0].specialty.name, 'Cardiology');
  assert.ok(!('score' in a.recommendations[0]), 'internal score is not exposed');
  const docs = a.recommendations[0].doctors;
  assert.deepStrictEqual(docs.map((d) => d.verificationStatus), ['demo'], 'unverified doctor filtered out');
  assert.ok(docs[0].verificationLabel.startsWith('DEMO ACCOUNT'));
  const json = JSON.stringify(a);
  assert.ok(!json.includes('leak@example.com') && !json.includes('password'), 'no private fields');
  assert.deepStrictEqual(a.answers.painAreas, ['Chest']);
  assert.strictEqual(a.answers.duration, '1 to 4 weeks');

  // all SQL is parameterized: patient id is passed as a parameter, never inside the SQL text
  for (const c of db.calls) assert.ok(!c.sql.includes('42'), c.sql);
  const docQuery = db.calls.find((c) => c.sql.includes('FROM doctor_profiles'));
  assert.deepStrictEqual(docQuery.params[0], ['verified', 'demo']);
});

test('emergency answers set emergency_flagged = 1', async () => {
  const db = fakeDb();
  const answers = validateQuestionnaire(validBody({ hasPain: false, painAreas: [], symptoms: ['one_sided_weakness'] })).value;
  const a = await service.createAssessment(db, 42, answers);
  assert.strictEqual(db.state.stored[2], 1);
  assert.strictEqual(a.safety.level, 'emergency');
});

test('a failed insert is rolled back', async () => {
  const db = fakeDb({ failOn: 'INSERT INTO questionnaire_responses' });
  const answers = validateQuestionnaire(validBody()).value;
  await assert.rejects(() => service.createAssessment(db, 42, answers));
  assert.strictEqual(db.state.rolledBack, true);
  assert.strictEqual(db.state.committed, false);
  assert.strictEqual(db.state.released, true);
});

test("getAssessment filters by the patient's own id", async () => {
  const db = fakeDb();
  assert.strictEqual(await service.getAssessment(db, 42, 999), null);
  const q = db.calls.find((c) => c.sql.includes('FROM questionnaire_submissions'));
  assert.match(q.sql, /WHERE id = \? AND patient_id = \?/);
  assert.deepStrictEqual(q.params, [999, 42]);
});

test('no doctor query is sent when there are no specialties', async () => {
  const db = fakeDb();
  const map = await service.findEligibleDoctors(db, []);
  assert.strictEqual(map.size, 0);
  assert.strictEqual(db.calls.length, 0);
});
