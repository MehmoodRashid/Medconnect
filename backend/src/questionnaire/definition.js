// The symptom questionnaire, defined once on the server.
// The frontend loads this through GET /api/questionnaire and draws the screens from it,
// and the backend uses the same definition to validate answers. Recommendations come only
// from the symptom_specialty_rules table (see services/recommendationEngine.js).
//
// Every symptom/pain/history key here must match a symptom_key in database/seed_stage2.sql
// (checked by backend/recommendation.test.js).

const VERSION = 'questionnaire-v1';

// symptom_key 'pain' + body_area
const PAIN_AREAS = [
  { key: 'head', label: 'Head (headache)' },
  { key: 'chest', label: 'Chest' },
  { key: 'abdomen', label: 'Stomach / abdomen' },
  { key: 'pelvis', label: 'Lower abdomen / pelvis' },
  { key: 'back', label: 'Back' },
  { key: 'flank', label: 'Side of the back (flank)' },
  { key: 'neck', label: 'Neck' },
  { key: 'joints', label: 'Joints (knees, hips, shoulders...)' },
  { key: 'muscles', label: 'Muscles' },
  { key: 'ear', label: 'Ear' },
  { key: 'skin', label: 'Skin' },
];

const SYMPTOM_GROUPS = [
  { id: 'general', label: 'General', symptoms: [
    { key: 'fever', label: 'Fever or high temperature' },
    { key: 'fatigue', label: 'Tiredness that does not go away' },
    { key: 'unexplained_weight_change', label: 'Weight loss or gain without trying' },
  ] },
  { id: 'heart', label: 'Heart and circulation', symptoms: [
    { key: 'palpitations', label: 'Racing, pounding or irregular heartbeat' },
    { key: 'leg_swelling', label: 'Swollen legs or ankles' },
    { key: 'fainting', label: 'Fainting or blacking out' },
  ] },
  { id: 'breathing', label: 'Breathing', symptoms: [
    { key: 'shortness_of_breath', label: 'Shortness of breath' },
    { key: 'cough', label: 'Cough' },
    { key: 'wheezing', label: 'Wheezing (whistling sound when breathing)' },
    { key: 'coughing_blood', label: 'Coughing up blood' },
  ] },
  { id: 'nerves', label: 'Brain and nerves', symptoms: [
    { key: 'dizziness', label: 'Dizziness or spinning feeling' },
    { key: 'numbness_tingling', label: 'Numbness or tingling' },
    { key: 'one_sided_weakness', label: 'Sudden weakness on one side of the body, face drooping or trouble speaking' },
    { key: 'seizure', label: 'Seizure or fit' },
    { key: 'memory_problems', label: 'Memory or concentration problems' },
    { key: 'tremor', label: 'Shaking or tremor' },
  ] },
  { id: 'digestion', label: 'Stomach and digestion', symptoms: [
    { key: 'nausea_vomiting', label: 'Nausea or vomiting' },
    { key: 'diarrhea', label: 'Diarrhea' },
    { key: 'constipation', label: 'Constipation' },
    { key: 'heartburn', label: 'Heartburn or acid reflux' },
    { key: 'blood_in_stool', label: 'Blood in stool' },
    { key: 'yellow_skin_eyes', label: 'Yellow skin or eyes' },
  ] },
  { id: 'bones', label: 'Bones, joints and muscles', symptoms: [
    { key: 'joint_stiffness', label: 'Stiff joints' },
    { key: 'limited_movement', label: 'Difficulty moving a joint or limb' },
  ] },
  { id: 'skin', label: 'Skin and hair', symptoms: [
    { key: 'skin_rash', label: 'Skin rash' },
    { key: 'itching', label: 'Itching' },
    { key: 'hair_loss', label: 'Hair loss' },
    { key: 'acne', label: 'Acne' },
    { key: 'mole_change', label: 'A mole that has changed' },
  ] },
  { id: 'ent', label: 'Ear, nose and throat', symptoms: [
    { key: 'hearing_loss', label: 'Hearing problems' },
    { key: 'ringing_in_ears', label: 'Ringing in the ears' },
    { key: 'nasal_congestion', label: 'Blocked or runny nose' },
    { key: 'sore_throat', label: 'Sore throat' },
    { key: 'sinus_pressure', label: 'Sinus pressure or facial pain' },
  ] },
  { id: 'mind', label: 'Mood and sleep', symptoms: [
    { key: 'low_mood', label: 'Low mood or feeling hopeless' },
    { key: 'anxiety', label: 'Anxiety or constant worry' },
    { key: 'sleep_problems', label: 'Trouble sleeping' },
    { key: 'self_harm_thoughts', label: 'Thoughts of harming myself' },
  ] },
  { id: 'urinary', label: 'Urinary', symptoms: [
    { key: 'painful_urination', label: 'Pain or burning when passing urine' },
    { key: 'frequent_urination', label: 'Needing to pass urine often' },
    { key: 'blood_in_urine', label: 'Blood in urine' },
  ] },
  { id: 'hormones', label: 'Hormones and metabolism', symptoms: [
    { key: 'excessive_thirst', label: 'Feeling very thirsty' },
    { key: 'heat_cold_intolerance', label: 'Feeling unusually hot or cold' },
  ] },
  { id: 'womens', label: "Women's health", symptoms: [
    { key: 'irregular_periods', label: 'Irregular or unusual periods' },
    { key: 'pregnancy_related', label: 'Pregnancy-related concern' },
    { key: 'abnormal_vaginal_discharge', label: 'Unusual vaginal discharge' },
  ] },
];

const HISTORY = [
  { key: 'history_diabetes', label: 'Diabetes' },
  { key: 'history_heart_disease', label: 'Heart disease' },
  { key: 'history_asthma', label: 'Asthma' },
  { key: 'history_thyroid', label: 'Thyroid condition' },
];

const DURATIONS = [
  { key: 'under_1_day', label: 'Less than a day' },
  { key: '1_to_7_days', label: '1 to 7 days' },
  { key: '1_to_4_weeks', label: '1 to 4 weeks' },
  { key: 'over_1_month', label: 'More than a month' },
];

const SEVERITIES = [
  { key: 'mild', label: 'Mild: I can carry on as normal' },
  { key: 'moderate', label: 'Moderate: it affects my daily activities' },
  { key: 'severe', label: 'Severe: I can hardly carry on' },
];

const RED_FLAG_ANSWERS = [
  { key: 'yes', label: 'Yes' },
  { key: 'no', label: 'No' },
  { key: 'unsure', label: 'Not sure' },
];

// Follow-up questions, asked ONLY when one of their trigger answers was selected.
// "yes" -> emergency guidance, "unsure" -> urgent guidance (safer default).
const RED_FLAG_QUESTIONS = [
  { key: 'rf_chest_pain', triggers: { painAreas: ['chest'] },
    text: 'Is the chest pain severe or crushing, spreading to your arm, jaw or back, or coming with sweating or breathlessness?',
    message: 'Severe chest pain, or chest pain that spreads or comes with sweating or breathlessness, can be a sign of a heart emergency.' },
  { key: 'rf_breathing', triggers: { symptoms: ['shortness_of_breath', 'wheezing'] },
    text: 'Are you struggling to breathe, or unable to speak in full sentences?',
    message: 'Severe difficulty breathing needs emergency care.' },
  { key: 'rf_headache', triggers: { painAreas: ['head'] },
    text: 'Did the headache start suddenly and very severely (the worst you have ever had), or come with a stiff neck, confusion or fainting?',
    message: 'A sudden, very severe headache, or one with a stiff neck, confusion or fainting, needs emergency assessment.' },
  { key: 'rf_fever', triggers: { symptoms: ['fever'] },
    text: 'With the fever, do you have a stiff neck, confusion, or a rash that does not fade when pressed?',
    message: 'Fever with a stiff neck, confusion or a rash that does not fade needs emergency assessment.' },
  { key: 'rf_bleeding', triggers: { symptoms: ['coughing_blood', 'blood_in_stool'] },
    text: 'Is there a large amount of blood, or do you feel faint or very dizzy?',
    message: 'Heavy bleeding, or bleeding with faintness, needs emergency care.' },
  { key: 'rf_pregnancy', triggers: { symptoms: ['pregnancy_related'] },
    text: 'Are you pregnant and have heavy bleeding, severe abdominal pain, or reduced baby movements?',
    message: 'Heavy bleeding, severe pain or reduced baby movements in pregnancy need emergency care.' },
];

// Symptoms that raise a safety notice as soon as they are selected (no follow-up needed).
const ALERT_SYMPTOMS = [
  { key: 'one_sided_weakness', level: 'emergency',
    message: 'Sudden weakness on one side of the body, a drooping face or trouble speaking can be signs of a stroke.' },
  { key: 'self_harm_thoughts', level: 'crisis',
    message: 'You told us you are having thoughts of harming yourself. You deserve support right now.' },
  { key: 'seizure', level: 'urgent',
    message: 'A seizure should be checked by a doctor promptly, especially if it is the first one.' },
  { key: 'coughing_blood', level: 'urgent', message: 'Coughing up blood should be checked by a doctor promptly.' },
  { key: 'blood_in_stool', level: 'urgent', message: 'Blood in the stool should be checked by a doctor promptly.' },
  { key: 'blood_in_urine', level: 'urgent', message: 'Blood in the urine should be checked by a doctor promptly.' },
  { key: 'yellow_skin_eyes', level: 'urgent', message: 'Yellowing of the skin or eyes should be checked by a doctor promptly.' },
];

// Safety guidance text. Numbers checked October 2026 (Rescue 1122 and Edhi 115 are listed
// for Karachi; Umang is a Pakistani mental health helpline). Re-check before final submission.
const GUIDANCE = {
  notice: 'This questionnaire is not for emergencies. If you have severe symptoms or think it may be an emergency, call Rescue 1122 or Edhi 115, or go to the nearest hospital emergency department now.',
  emergency: 'Do not wait for an online appointment. Call your local emergency number now (in Pakistan: Rescue 1122 or Edhi 115) or go to the nearest hospital emergency department.',
  urgent: 'Please get medical care promptly, today if possible, at a clinic or hospital. Virtual appointments are not suitable for urgent problems. If things get worse, call your local emergency number (Rescue 1122 or Edhi 115).',
  crisis: 'If you might act on these thoughts, call your local emergency number (Rescue 1122 or Edhi 115) or go to the nearest emergency department now. You can also contact a mental health helpline such as Umang Pakistan (umang.com.pk), and talk to someone you trust. You do not have to go through this alone.',
  severe: 'You described your symptoms as severe. If they are getting worse quickly, get medical care in person today.',
};

const DISCLAIMER = 'This is a rule-based pre-assessment, not a diagnosis. It suggests which type of specialist people commonly see for the symptoms you selected. The rules are a prototype reference and have not been clinically validated. Always follow the advice of a qualified doctor. MedConnect is not an emergency service.';

const FALLBACK_SPECIALTY = 'General Physician';

// Lookup helpers
const painAreaLabel = new Map(PAIN_AREAS.map((p) => [p.key, p.label]));
const symptomLabel = new Map(SYMPTOM_GROUPS.flatMap((g) => g.symptoms.map((s) => [s.key, s.label])));
const historyLabel = new Map(HISTORY.map((h) => [h.key, h.label]));

// Which follow-up questions apply to a set of answers.
function triggeredRedFlagQuestions({ painAreas = [], symptoms = [] }) {
  return RED_FLAG_QUESTIONS.filter((q) =>
    (q.triggers.painAreas || []).some((k) => painAreas.includes(k)) ||
    (q.triggers.symptoms || []).some((k) => symptoms.includes(k)));
}

// The JSON sent to the frontend.
function publicDefinition() {
  return {
    version: VERSION,
    painAreas: PAIN_AREAS,
    symptomGroups: SYMPTOM_GROUPS,
    history: HISTORY,
    durations: DURATIONS,
    severities: SEVERITIES,
    redFlagAnswers: RED_FLAG_ANSWERS,
    redFlagQuestions: RED_FLAG_QUESTIONS.map(({ key, text, triggers }) => ({ key, text, triggers })),
    alertSymptoms: ALERT_SYMPTOMS,
    guidance: GUIDANCE,
    disclaimer: DISCLAIMER,
    limits: { otherSymptoms: 500, mainConcern: 255 },
  };
}

module.exports = {
  VERSION, PAIN_AREAS, SYMPTOM_GROUPS, HISTORY, DURATIONS, SEVERITIES, RED_FLAG_ANSWERS,
  RED_FLAG_QUESTIONS, ALERT_SYMPTOMS, GUIDANCE, DISCLAIMER, FALLBACK_SPECIALTY,
  painAreaLabel, symptomLabel, historyLabel, triggeredRedFlagQuestions, publicDefinition,
};
