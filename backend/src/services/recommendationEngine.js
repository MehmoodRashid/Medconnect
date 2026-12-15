// Rule-based specialty recommendation (proposal Feature 3). Pure functions: no database,
// no Express, so it is easy to unit-test and to swap or extend later (e.g. the FYP-II
// Python model can be added as a separate service; this engine stays the patient-side triage).
//
// How it works
//   1. Turn the validated answers into "findings" (pain + location, symptoms, history).
//   2. A rule matches a finding when symptom_key matches and body_area matches (NULL = NULL).
//   3. Add up rule weights per specialty and keep the explanation of every matched rule.
//   4. Rank specialties; keep the top one plus close alternatives (at most 3).
//   5. Describe how clear the result is in words (no percentages), and suggest a
//      General Physician as a clearly labelled fallback when the match is weak or empty.
// Safety checks (emergency / urgent / crisis) are separate and never depend on rule weights.
const def = require('../questionnaire/definition');

const ENGINE_VERSION = 'rules-v1';
const MAX_RECOMMENDATIONS = 3;
const LOW_SCORE = 3; // a top total below this means only weak evidence

function buildFindings(answers) {
  const findings = [];
  for (const area of answers.painAreas) {
    findings.push({ symptomKey: 'pain', bodyArea: area, label: `Pain: ${def.painAreaLabel.get(area) || area}` });
  }
  for (const key of answers.symptoms) {
    findings.push({ symptomKey: key, bodyArea: null, label: def.symptomLabel.get(key) || key });
  }
  for (const key of answers.history) {
    findings.push({ symptomKey: key, bodyArea: null, label: `Existing condition: ${def.historyLabel.get(key) || key}` });
  }
  return findings;
}

const sameArea = (a, b) => (a === null || a === undefined ? b === null || b === undefined : a === b);

// rules: [{ symptomKey, bodyArea, specialtyId, specialtyName, specialtyDescription, weight, explanation }]
// fallbackSpecialty: { id, name, description } or null
function recommend(answers, rules, fallbackSpecialty = null) {
  const findings = buildFindings(answers);
  const bySpecialty = new Map();
  const unmatched = [];

  for (const f of findings) {
    const hits = rules.filter((r) => r.symptomKey === f.symptomKey && sameArea(r.bodyArea, f.bodyArea));
    if (!hits.length) { unmatched.push(f.label); continue; }
    for (const r of hits) {
      let s = bySpecialty.get(r.specialtyId);
      if (!s) {
        s = { specialty: { id: r.specialtyId, name: r.specialtyName, description: r.specialtyDescription || null }, score: 0, reasons: [] };
        bySpecialty.set(r.specialtyId, s);
      }
      s.score += Number(r.weight) || 0;
      s.reasons.push({ finding: f.label, explanation: r.explanation });
    }
  }

  const ranked = [...bySpecialty.values()].sort((a, b) =>
    b.score - a.score || b.reasons.length - a.reasons.length || a.specialty.name.localeCompare(b.specialty.name));

  let recommendations = [];
  let confidence = 'none';
  if (ranked.length) {
    const top = ranked[0].score;
    recommendations = ranked.filter((s) => s.score * 2 >= top).slice(0, MAX_RECOMMENDATIONS);
    if (top < LOW_SCORE) confidence = 'low';
    else if (recommendations.length > 1 && recommendations[1].score >= top - 1) confidence = 'mixed';
    else confidence = 'clear';
  }

  let fallback = null;
  if ((confidence === 'none' || confidence === 'low') && fallbackSpecialty &&
      !recommendations.some((r) => r.specialty.id === fallbackSpecialty.id)) {
    fallback = {
      specialty: fallbackSpecialty,
      explanation: confidence === 'none'
        ? 'None of your answers matched our reference rules, so we cannot suggest a specialist. A general physician is the usual first point of contact and can refer you if needed.'
        : 'Your answers only weakly match a specialty. A general physician is a good first point of contact and can refer you if needed.',
    };
  }

  return {
    engineVersion: ENGINE_VERSION,
    confidence,
    recommendations,
    fallback,
    unmatched,
    otherSymptomsNote: answers.otherSymptoms
      ? 'Text you typed in your own words is saved for your doctor to read, but it is not used to choose a specialty.'
      : null,
  };
}

const LEVEL_RANK = { urgent: 1, emergency: 2 };

// Safety screening, independent of the rules table.
function evaluateSafety(answers) {
  const reasons = [];
  let level = null;
  let crisis = false;
  const raise = (l) => { if (!level || LEVEL_RANK[l] > LEVEL_RANK[level]) level = l; };

  for (const a of def.ALERT_SYMPTOMS) {
    if (!answers.symptoms.includes(a.key)) continue;
    if (a.level === 'crisis') { crisis = true; raise('emergency'); } else raise(a.level);
    reasons.push({ key: a.key, level: a.level, message: a.message });
  }
  for (const q of def.RED_FLAG_QUESTIONS) {
    const ans = answers.redFlags[q.key];
    if (ans === 'yes') { raise('emergency'); reasons.push({ key: q.key, level: 'emergency', message: q.message }); }
    if (ans === 'unsure') {
      raise('urgent');
      reasons.push({ key: q.key, level: 'urgent', message: `You were not sure about a warning sign. ${q.message} If in doubt, get checked in person.` });
    }
  }
  if (answers.severity === 'severe') {
    raise('urgent');
    reasons.push({ key: 'severity', level: 'urgent', message: def.GUIDANCE.severe });
  }

  return {
    level,
    crisis,
    reasons,
    guidance: level ? def.GUIDANCE[level] : null,
    crisisGuidance: crisis ? def.GUIDANCE.crisis : null,
  };
}

// Short text for questionnaire_submissions.main_complaint (VARCHAR 255, NOT NULL).
function mainComplaintText(answers) {
  if (answers.mainConcern) return answers.mainConcern.slice(0, 255);
  const labels = buildFindings({ ...answers, history: [] }).map((f) => f.label);
  if (answers.otherSymptoms) labels.push(answers.otherSymptoms);
  const text = labels.join(', ') || 'Symptom questionnaire';
  return text.length > 255 ? `${text.slice(0, 252)}...` : text;
}

module.exports = { recommend, evaluateSafety, buildFindings, mainComplaintText, ENGINE_VERSION };
