// Validates and normalizes questionnaire answers (same { errors, value } style as validators.js).
const def = require('../questionnaire/definition');

const PAIN_KEYS = new Set(def.PAIN_AREAS.map((p) => p.key));
const SYMPTOM_KEYS = new Set(def.SYMPTOM_GROUPS.flatMap((g) => g.symptoms.map((s) => s.key)));
const HISTORY_KEYS = new Set(def.HISTORY.map((h) => h.key));
const DURATION_KEYS = new Set(def.DURATIONS.map((d) => d.key));
const SEVERITY_KEYS = new Set(def.SEVERITIES.map((s) => s.key));
const RED_FLAG_ANSWER_KEYS = new Set(def.RED_FLAG_ANSWERS.map((a) => a.key));
const RED_FLAG_KEYS = new Set(def.RED_FLAG_QUESTIONS.map((q) => q.key));

const MAX_OTHER = 500;
const MAX_CONCERN = 255;

// Returns a de-duplicated array of allowed keys, or records an error.
function keyList(raw, allowed, field, errors) {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.some((k) => typeof k !== 'string')) {
    errors[field] = 'Invalid selection.';
    return [];
  }
  const keys = [...new Set(raw.map((k) => k.trim()))];
  if (keys.some((k) => !allowed.has(k))) {
    errors[field] = 'One or more selected options are not recognised.';
    return [];
  }
  return keys;
}

function optionalText(raw, max, field, errors) {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string') { errors[field] = 'Invalid text.'; return null; }
  // Collapse control characters; keep the text otherwise as written (React escapes it on display).
  const v = raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
  if (!v) return null;
  if (v.length > max) { errors[field] = `Must be at most ${max} characters.`; return null; }
  return v;
}

function validateQuestionnaire(body) {
  const errors = {};
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { errors: { form: 'Please answer the questionnaire.' }, value: null };
  }
  const value = {};

  if (typeof body.hasPain !== 'boolean') errors.hasPain = 'Please tell us whether you have pain.';
  value.hasPain = body.hasPain === true;

  value.painAreas = keyList(body.painAreas, PAIN_KEYS, 'painAreas', errors);
  if (value.hasPain && !value.painAreas.length && !errors.painAreas) errors.painAreas = 'Select where you feel the pain.';
  if (!value.hasPain && value.painAreas.length) errors.painAreas = 'You answered "no pain" - remove the pain locations or change your answer.';

  value.symptoms = keyList(body.symptoms, SYMPTOM_KEYS, 'symptoms', errors);
  value.otherSymptoms = optionalText(body.otherSymptoms, MAX_OTHER, 'otherSymptoms', errors);
  value.history = keyList(body.history, HISTORY_KEYS, 'history', errors);
  value.mainConcern = optionalText(body.mainConcern, MAX_CONCERN, 'mainConcern', errors);

  if (!errors.painAreas && !errors.symptoms && !errors.otherSymptoms &&
      !value.painAreas.length && !value.symptoms.length && !value.otherSymptoms) {
    errors.symptoms = 'Select at least one symptom, or describe your problem in your own words.';
  }

  value.duration = typeof body.duration === 'string' ? body.duration : '';
  if (!DURATION_KEYS.has(value.duration)) errors.duration = 'Select how long you have had these symptoms.';
  value.severity = typeof body.severity === 'string' ? body.severity : '';
  if (!SEVERITY_KEYS.has(value.severity)) errors.severity = 'Select how severe your symptoms are.';

  // Follow-up answers: required for every triggered question; answers to questions that
  // were not triggered are dropped, unknown question keys are rejected.
  value.redFlags = {};
  const rf = body.redFlags === undefined || body.redFlags === null ? {} : body.redFlags;
  if (typeof rf !== 'object' || Array.isArray(rf)) {
    errors.redFlags = 'Invalid follow-up answers.';
  } else if (Object.keys(rf).some((k) => !RED_FLAG_KEYS.has(k))) {
    errors.redFlags = 'Unknown follow-up question.';
  } else {
    const missing = [];
    for (const q of def.triggeredRedFlagQuestions(value)) {
      const a = rf[q.key];
      if (!RED_FLAG_ANSWER_KEYS.has(a)) missing.push(q.key);
      else value.redFlags[q.key] = a;
    }
    if (missing.length) {
      errors.redFlags = 'Please answer all follow-up questions.';
      errors.redFlagKeys = missing;
    }
  }

  return { errors, value };
}

module.exports = { validateQuestionnaire };
