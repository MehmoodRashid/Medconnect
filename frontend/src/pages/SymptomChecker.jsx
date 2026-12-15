import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/client.js';
import Field from '../components/Field.jsx';

// Multi-step symptom questionnaire. Questions and options are loaded from the backend
// (GET /api/questionnaire); the recommendation is calculated on the server from the
// database rules. This page only collects and checks answers.
const STEPS = ['Pain', 'Symptoms', 'Details', 'Review'];
// Which step a server-side field error belongs to.
const FIELD_STEP = { hasPain: 0, painAreas: 0, symptoms: 1, otherSymptoms: 1, duration: 2, severity: 2, redFlags: 2, history: 3, mainConcern: 3, form: 0 };

const emptyAnswers = {
  hasPain: null, painAreas: [], symptoms: [], otherSymptoms: '',
  duration: '', severity: '', redFlags: {}, history: [], mainConcern: '',
};

function triggered(questions, answers) {
  return questions.filter((q) =>
    (q.triggers.painAreas || []).some((k) => answers.painAreas.includes(k)) ||
    (q.triggers.symptoms || []).some((k) => answers.symptoms.includes(k)));
}

function validateStep(step, a, def) {
  const e = {};
  if (step === 0) {
    if (a.hasPain === null) e.hasPain = 'Please answer yes or no.';
    else if (a.hasPain && !a.painAreas.length) e.painAreas = 'Select where you feel the pain.';
  }
  if (step === 1) {
    if (!a.painAreas.length && !a.symptoms.length && !a.otherSymptoms.trim()) {
      e.symptoms = 'Select at least one symptom, or describe your problem in your own words.';
    }
    if (a.otherSymptoms.length > def.limits.otherSymptoms) e.otherSymptoms = `Must be at most ${def.limits.otherSymptoms} characters.`;
  }
  if (step === 2) {
    if (!a.duration) e.duration = 'Select how long you have had these symptoms.';
    if (!a.severity) e.severity = 'Select how severe your symptoms are.';
    if (triggered(def.redFlagQuestions, a).some((q) => !a.redFlags[q.key])) e.redFlags = 'Please answer every question above.';
  }
  if (step === 3 && a.mainConcern.length > def.limits.mainConcern) e.mainConcern = `Must be at most ${def.limits.mainConcern} characters.`;
  return e;
}

function CheckOption({ name, option, checked, onChange }) {
  return (
    <label className={`option${checked ? ' selected' : ''}`}>
      <input type="checkbox" name={name} value={option.key} checked={checked} onChange={onChange} />
      <span>{option.label}</span>
    </label>
  );
}

function RadioGroup({ name, legend, options, value, onChange, error }) {
  return (
    <fieldset className={`group${error ? ' has-error' : ''}`}>
      <legend>{legend}</legend>
      <div className="options options-inline">
        {options.map((o) => (
          <label key={o.key} className={`option${value === o.key ? ' selected' : ''}`}>
            <input type="radio" name={name} value={o.key} checked={value === o.key} onChange={() => onChange(o.key)} />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
      {error && <small className="error" role="alert">{error}</small>}
    </fieldset>
  );
}

export default function SymptomChecker() {
  const navigate = useNavigate();
  const [def, setDef] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState(emptyAnswers);
  const [errors, setErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [busy, setBusy] = useState(false);
  const headingRef = useRef(null);

  const load = () => {
    setLoadError('');
    api('/questionnaire').then((d) => setDef(d.questionnaire)).catch((e) => setLoadError(e.message));
  };
  useEffect(load, []);
  useEffect(() => { if (headingRef.current) headingRef.current.focus(); }, [step]);

  if (loadError) {
    return (
      <div className="card narrow">
        <h2>Symptom checker</h2>
        <div className="alert alert-error" role="alert">Could not load the questionnaire: {loadError}</div>
        <div className="actions"><button className="btn" onClick={load}>Try again</button><Link className="btn btn-outline" to="/dashboard">Back to dashboard</Link></div>
      </div>
    );
  }
  if (!def) return <p className="center-note">Loading the questionnaire...</p>;

  const toggle = (field, key) => (e) => {
    const list = e.target.checked ? [...answers[field], key] : answers[field].filter((k) => k !== key);
    setAnswers({ ...answers, [field]: list });
  };
  const set = (field, value) => setAnswers({ ...answers, [field]: value });
  const questions = triggered(def.redFlagQuestions, answers);
  const alerts = def.alertSymptoms.filter((a) => a.level !== 'urgent' && answers.symptoms.includes(a.key));

  const next = () => {
    const e = validateStep(step, answers, def);
    setErrors(e);
    if (!Object.keys(e).length) setStep(step + 1);
  };
  const back = () => { setErrors({}); setStep(step - 1); };

  const submit = async (ev) => {
    ev.preventDefault();
    for (let s = 0; s < STEPS.length; s++) {
      const e = validateStep(s, answers, def);
      if (Object.keys(e).length) { setErrors(e); setStep(s); return; }
    }
    setBusy(true); setSubmitError(''); setErrors({});
    const redFlags = Object.fromEntries(questions.map((q) => [q.key, answers.redFlags[q.key]]));
    try {
      const { assessment } = await api('/questionnaire/submissions', {
        method: 'POST',
        body: { ...answers, painAreas: answers.hasPain ? answers.painAreas : [], redFlags },
      });
      navigate(`/symptom-checker/results/${assessment.id}`, { state: { assessment } });
    } catch (err) {
      const fe = err.fieldErrors || {};
      setSubmitError(err.message);
      setErrors(fe);
      const steps = Object.keys(fe).map((k) => FIELD_STEP[k]).filter((s) => s !== undefined);
      if (steps.length) setStep(Math.min(...steps));
    } finally {
      setBusy(false);
    }
  };

  const labelOf = (list, key) => (list.find((o) => o.key === key) || {}).label;
  const allSymptoms = def.symptomGroups.flatMap((g) => g.symptoms);

  return (
    <div className="card checker">
      <h2 ref={headingRef} tabIndex={-1}>Symptom checker</h2>
      <p className="muted">Answer a few questions and we will suggest which type of specialist to consult. It takes about two minutes.</p>
      <div className="notice notice-left">{def.guidance.notice}</div>

      <ol className="stepper" aria-label="Progress">
        {STEPS.map((s, i) => (
          <li key={s} className={i === step ? 'current' : i < step ? 'done' : ''} aria-current={i === step ? 'step' : undefined}>
            <span className="step-num">{i + 1}</span> {s}
          </li>
        ))}
      </ol>

      {submitError && <div className="alert alert-error" role="alert">{submitError}</div>}

      <form onSubmit={submit} noValidate>
        {step === 0 && (
          <>
            <RadioGroup name="hasPain" legend="Do you have any pain?" value={answers.hasPain === null ? '' : answers.hasPain ? 'yes' : 'no'}
              options={[{ key: 'yes', label: 'Yes' }, { key: 'no', label: 'No' }]} error={errors.hasPain}
              onChange={(v) => setAnswers({ ...answers, hasPain: v === 'yes', painAreas: v === 'yes' ? answers.painAreas : [] })} />
            {answers.hasPain && (
              <fieldset className={`group${errors.painAreas ? ' has-error' : ''}`}>
                <legend>Where do you feel the pain? <span className="muted">(select all that apply)</span></legend>
                <div className="options">
                  {def.painAreas.map((o) => <CheckOption key={o.key} name="painAreas" option={o} checked={answers.painAreas.includes(o.key)} onChange={toggle('painAreas', o.key)} />)}
                </div>
                {errors.painAreas && <small className="error" role="alert">{errors.painAreas}</small>}
              </fieldset>
            )}
          </>
        )}

        {step === 1 && (
          <>
            <p className="muted">Select any other symptoms you have{answers.painAreas.length ? ' (optional, since you already told us about pain)' : ''}.</p>
            {def.symptomGroups.map((g) => (
              <fieldset key={g.id} className="group">
                <legend>{g.label}</legend>
                <div className="options">
                  {g.symptoms.map((o) => <CheckOption key={o.key} name="symptoms" option={o} checked={answers.symptoms.includes(o.key)} onChange={toggle('symptoms', o.key)} />)}
                </div>
              </fieldset>
            ))}
            {alerts.map((a) => (
              <div key={a.key} className="alert alert-error" role="alert">
                <strong>{a.message}</strong> {a.level === 'crisis' ? def.guidance.crisis : def.guidance.emergency}
              </div>
            ))}
            <Field label="Something else? Describe it in your own words (optional)" name="otherSymptoms" error={errors.otherSymptoms}
              hint="Your doctor can read this, but it is not used to choose a specialty.">
              <textarea id="otherSymptoms" rows="2" maxLength={def.limits.otherSymptoms} value={answers.otherSymptoms} onChange={(e) => set('otherSymptoms', e.target.value)} />
            </Field>
            {errors.symptoms && <div className="alert alert-error" role="alert">{errors.symptoms}</div>}
          </>
        )}

        {step === 2 && (
          <>
            <RadioGroup name="duration" legend="How long have you had these symptoms?" options={def.durations} value={answers.duration} onChange={(v) => set('duration', v)} error={errors.duration} />
            <RadioGroup name="severity" legend="How severe are they?" options={def.severities} value={answers.severity} onChange={(v) => set('severity', v)} error={errors.severity} />
            {questions.length > 0 && <h3 className="subhead">A few safety questions</h3>}
            {questions.map((q) => (
              <RadioGroup key={q.key} name={q.key} legend={q.text} options={def.redFlagAnswers} value={answers.redFlags[q.key] || ''}
                onChange={(v) => set('redFlags', { ...answers.redFlags, [q.key]: v })}
                error={errors.redFlags && !answers.redFlags[q.key] ? 'Please answer this question.' : null} />
            ))}
            {errors.redFlags && <div className="alert alert-error" role="alert">{typeof errors.redFlags === 'string' ? errors.redFlags : 'Please answer every question above.'}</div>}
          </>
        )}

        {step === 3 && (
          <>
            <fieldset className="group">
              <legend>Do you have any of these long-term conditions? <span className="muted">(optional)</span></legend>
              <div className="options">
                {def.history.map((o) => <CheckOption key={o.key} name="history" option={o} checked={answers.history.includes(o.key)} onChange={toggle('history', o.key)} />)}
              </div>
            </fieldset>
            <Field label="What is your main concern? (optional)" name="mainConcern" error={errors.mainConcern}>
              <input id="mainConcern" maxLength={def.limits.mainConcern} value={answers.mainConcern} onChange={(e) => set('mainConcern', e.target.value)} />
            </Field>
            <div className="summary">
              <h3 className="subhead">Check your answers</h3>
              <dl className="details">
                <dt>Pain</dt><dd>{answers.hasPain ? answers.painAreas.map((k) => labelOf(def.painAreas, k)).join(', ') : 'No pain'}</dd>
                <dt>Symptoms</dt><dd>{answers.symptoms.map((k) => labelOf(allSymptoms, k)).join(', ') || 'None selected'}</dd>
                {answers.otherSymptoms.trim() && (<><dt>In your words</dt><dd>{answers.otherSymptoms}</dd></>)}
                <dt>Duration</dt><dd>{labelOf(def.durations, answers.duration)}</dd>
                <dt>Severity</dt><dd>{labelOf(def.severities, answers.severity)}</dd>
              </dl>
            </div>
            <p className="small muted">{def.disclaimer}</p>
          </>
        )}

        <div className="actions">
          {step > 0 && <button type="button" className="btn btn-outline" onClick={back} disabled={busy}>Back</button>}
          {step < STEPS.length - 1 && <button type="button" className="btn" onClick={next}>Next</button>}
          {step === STEPS.length - 1 && <button type="submit" className="btn" disabled={busy}>{busy ? 'Getting suggestions...' : 'Submit'}</button>}
          <Link to="/dashboard" className="link-cancel">Cancel</Link>
        </div>
      </form>
    </div>
  );
}
