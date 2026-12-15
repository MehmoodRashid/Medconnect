// Database work for the symptom questionnaire. Every function receives the pool (db) so the
// logic can be tested with a fake database. All SQL uses "?" placeholders.
const def = require('../questionnaire/definition');
const engine = require('./recommendationEngine');

// Only these doctors are shown to patients. 'unverified' and 'rejected' doctors never appear.
const PATIENT_VISIBLE_STATUSES = ['verified', 'demo'];
const VERIFICATION_LABELS = {
  verified: 'Verified by MedConnect',
  demo: 'DEMO ACCOUNT - sample doctor for testing, not a real person',
};
const DOCTORS_PER_SPECIALTY = 5;

async function loadRules(db) {
  const [rows] = await db.query(
    `SELECT r.symptom_key AS symptomKey, r.body_area AS bodyArea, r.specialty_id AS specialtyId,
            r.weight, r.explanation, s.name AS specialtyName, s.description AS specialtyDescription
       FROM symptom_specialty_rules r
       JOIN specialties s ON s.id = r.specialty_id
      WHERE r.is_active = 1`
  );
  return rows;
}

async function loadSpecialtyByName(db, name) {
  const [rows] = await db.query('SELECT id, name, description FROM specialties WHERE name = ?', [name]);
  return rows[0] || null;
}

// Doctors patients may see, grouped by specialty id. Never returns email, phone or licence number.
async function findEligibleDoctors(db, specialtyIds) {
  const ids = [...new Set(specialtyIds.filter((id) => Number.isInteger(id)))];
  if (!ids.length) return new Map();
  const [rows] = await db.query(
    `SELECT d.user_id AS id, d.full_name AS fullName, d.specialty_id AS specialtyId,
            d.qualifications, d.experience_years AS experienceYears, d.verification_status AS verificationStatus,
            (SELECT MIN(CONCAT(a.slot_date, ' ', a.start_time))
               FROM doctor_availability a
               LEFT JOIN appointments ap ON ap.active_slot_id = a.id
              WHERE a.doctor_id = d.user_id AND ap.id IS NULL
                AND (a.slot_date > CURDATE() OR (a.slot_date = CURDATE() AND a.start_time > CURTIME()))) AS nextAvailable,
            (SELECT COUNT(*)
               FROM doctor_availability a
               LEFT JOIN appointments ap ON ap.active_slot_id = a.id
              WHERE a.doctor_id = d.user_id AND ap.id IS NULL
                AND (a.slot_date > CURDATE() OR (a.slot_date = CURDATE() AND a.start_time > CURTIME()))) AS openSlots
       FROM doctor_profiles d
       JOIN users u ON u.id = d.user_id
      WHERE u.is_active = 1
        AND d.verification_status IN (?)
        AND d.specialty_id IN (?)
      ORDER BY d.verification_status = 'verified' DESC, d.full_name`,
    [PATIENT_VISIBLE_STATUSES, ids]
  );
  const grouped = new Map(ids.map((id) => [id, []]));
  for (const r of rows) {
    if (!PATIENT_VISIBLE_STATUSES.includes(r.verificationStatus)) continue; // defence in depth
    const list = grouped.get(r.specialtyId);
    if (!list || list.length >= DOCTORS_PER_SPECIALTY) continue;
    list.push({
      id: r.id,
      fullName: r.fullName,
      qualifications: r.qualifications,
      experienceYears: r.experienceYears,
      verificationStatus: r.verificationStatus,
      verificationLabel: VERIFICATION_LABELS[r.verificationStatus],
      isDemo: r.verificationStatus === 'demo',
      nextAvailable: r.nextAvailable || null,
      openSlots: Number(r.openSlots) || 0,
    });
  }
  return grouped;
}

// JSON columns are selected with CAST(... AS CHAR) so they always arrive as text,
// whatever the mysql2 JSON settings are.
const parseJson = (v) => (v === null || v === undefined ? null : JSON.parse(v));
const label = (list, key) => (list.find((o) => o.key === key) || {}).label || key;

// Turn stored question_key/answer_value rows back into a readable summary for the patient.
function summarizeAnswers(responseRows) {
  const a = Object.fromEntries(responseRows.map((r) => [r.questionKey, parseJson(r.answerValue)]));
  return {
    painAreas: (a.pain_areas || []).map((k) => def.painAreaLabel.get(k) || k),
    symptoms: (a.symptoms || []).map((k) => def.symptomLabel.get(k) || k),
    otherSymptoms: a.other_symptoms || null,
    duration: a.duration ? label(def.DURATIONS, a.duration) : null,
    severity: a.severity ? label(def.SEVERITIES, a.severity) : null,
    history: (a.history || []).map((k) => def.historyLabel.get(k) || k),
    mainConcern: a.main_concern || null,
    // Safety follow-up questions that were asked, with the answer given.
    followUps: Object.entries(a.red_flags || {}).map(([key, answer]) => ({
      question: (def.RED_FLAG_QUESTIONS.find((q) => q.key === key) || {}).text || key,
      answer: label(def.RED_FLAG_ANSWERS, answer),
    })),
  };
}

// GET one assessment. The patient id is part of the WHERE clause, so a patient can never
// read someone else's assessment (a wrong id simply returns null -> 404).
async function getAssessment(db, patientId, submissionId) {
  const [rows] = await db.query(
    `SELECT id, created_at AS createdAt, main_complaint AS mainComplaint,
            CAST(recommendation_details AS CHAR) AS details
       FROM questionnaire_submissions
      WHERE id = ? AND patient_id = ?`,
    [submissionId, patientId]
  );
  if (!rows[0]) return null;
  const sub = rows[0];
  const details = parseJson(sub.details) || {};
  const [responses] = await db.query(
    'SELECT question_key AS questionKey, CAST(answer_value AS CHAR) AS answerValue FROM questionnaire_responses WHERE submission_id = ?',
    [sub.id]
  );

  const recs = details.recommendations || [];
  const specialtyIds = recs.map((r) => r.specialty.id);
  if (details.fallback) specialtyIds.push(details.fallback.specialty.id);
  const doctors = await findEligibleDoctors(db, specialtyIds);

  return {
    id: sub.id,
    createdAt: sub.createdAt,
    mainComplaint: sub.mainComplaint,
    engineVersion: details.engineVersion,
    confidence: details.confidence,
    safety: details.safety,
    // The internal score is deliberately not sent: it is a sum of prototype weights, not a probability.
    recommendations: recs.map((r) => ({
      specialty: r.specialty,
      reasons: r.reasons,
      doctors: doctors.get(r.specialty.id) || [],
    })),
    fallback: details.fallback
      ? { ...details.fallback, doctors: doctors.get(details.fallback.specialty.id) || [] }
      : null,
    unmatched: details.unmatched || [],
    otherSymptomsNote: details.otherSymptomsNote || null,
    answers: summarizeAnswers(responses),
    disclaimer: def.DISCLAIMER,
  };
}

// Run the engine on validated answers, save the submission + answers in one transaction,
// and return the saved assessment.
async function createAssessment(db, patientId, answers) {
  const rules = await loadRules(db);
  const fallbackSpecialty = await loadSpecialtyByName(db, def.FALLBACK_SPECIALTY);
  const result = engine.recommend(answers, rules, fallbackSpecialty);
  const safety = engine.evaluateSafety(answers);
  const details = { questionnaireVersion: def.VERSION, ...result, safety };
  const top = result.recommendations[0];

  const responseRows = [
    ['has_pain', answers.hasPain],
    ['pain_areas', answers.painAreas],
    ['symptoms', answers.symptoms],
    ['other_symptoms', answers.otherSymptoms],
    ['duration', answers.duration],
    ['severity', answers.severity],
    ['red_flags', answers.redFlags],
    ['history', answers.history],
    ['main_concern', answers.mainConcern],
  ];

  const conn = await db.getConnection();
  let submissionId;
  try {
    await conn.beginTransaction();
    const [ins] = await conn.query(
      `INSERT INTO questionnaire_submissions
         (patient_id, main_complaint, emergency_flagged, recommended_specialty_id, recommendation_details)
       VALUES (?, ?, ?, ?, ?)`,
      [patientId, engine.mainComplaintText(answers), safety.level === 'emergency' ? 1 : 0,
       top ? top.specialty.id : null, JSON.stringify(details)]
    );
    submissionId = ins.insertId;
    await conn.query(
      'INSERT INTO questionnaire_responses (submission_id, question_key, answer_value) VALUES ?',
      [responseRows.map(([key, val]) => [submissionId, key, JSON.stringify(val === undefined ? null : val)])]
    );
    await conn.commit();
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
  return getAssessment(db, patientId, submissionId);
}

// The assessment as a doctor sees it through an authorized appointment (see appointmentService).
// Same ownership filter (id AND patient_id); no patient-facing doctor lists.
async function getAssessmentForDoctor(db, patientId, submissionId) {
  const [rows] = await db.query(
    `SELECT s.id, s.created_at AS createdAt, s.main_complaint AS mainComplaint, s.emergency_flagged AS emergencyFlagged,
            CAST(s.recommendation_details AS CHAR) AS details
       FROM questionnaire_submissions s
      WHERE s.id = ? AND s.patient_id = ?`,
    [submissionId, patientId]
  );
  if (!rows[0]) return null;
  const sub = rows[0];
  const details = parseJson(sub.details) || {};
  const [responses] = await db.query(
    'SELECT question_key AS questionKey, CAST(answer_value AS CHAR) AS answerValue FROM questionnaire_responses WHERE submission_id = ?',
    [sub.id]
  );
  return {
    id: sub.id,
    createdAt: sub.createdAt,
    mainComplaint: sub.mainComplaint,
    emergencyFlagged: Boolean(Number(sub.emergencyFlagged)),
    engineVersion: details.engineVersion,
    confidence: details.confidence,
    safety: details.safety || null,
    recommendations: (details.recommendations || []).map((r) => ({ specialty: r.specialty, reasons: r.reasons })),
    fallback: details.fallback ? { specialty: details.fallback.specialty, explanation: details.fallback.explanation } : null,
    unmatched: details.unmatched || [],
    answers: summarizeAnswers(responses),
    note: 'Patient-reported answers and a rule-based specialty suggestion. This is not a diagnosis.',
  };
}

async function listAssessments(db, patientId) {
  const [rows] = await db.query(
    `SELECT s.id, s.created_at AS createdAt, s.main_complaint AS mainComplaint,
            s.emergency_flagged AS emergencyFlagged, sp.name AS recommendedSpecialty
       FROM questionnaire_submissions s
       LEFT JOIN specialties sp ON sp.id = s.recommended_specialty_id
      WHERE s.patient_id = ?
      ORDER BY s.created_at DESC, s.id DESC
      LIMIT 20`,
    [patientId]
  );
  return rows.map((r) => ({ ...r, emergencyFlagged: Boolean(r.emergencyFlagged) }));
}

module.exports = {
  createAssessment, getAssessment, getAssessmentForDoctor, listAssessments, findEligibleDoctors, loadRules,
  PATIENT_VISIBLE_STATUSES, VERIFICATION_LABELS,
};
