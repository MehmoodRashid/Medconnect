import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { api } from '../api/client.js';
import SafetyNotice from '../components/SafetyNotice.jsx';
import DoctorCard from '../components/DoctorCard.jsx';

// Shows one saved assessment. Works on page refresh too: if the result was not passed
// from the questionnaire page, it is loaded from GET /api/questionnaire/submissions/:id.
const SUMMARY = {
  clear: 'Based on the rules, your answers point most clearly to the first specialty below.',
  mixed: 'Your answers fit more than one specialty. The suggestions below are listed in order, but any of them is a reasonable place to start.',
  low: 'Your answers only weakly match a specialty, so treat these suggestions with caution.',
  none: 'We could not match your answers to a specialty using our rules.',
};

const EMERGENCY_TEXT = 'Virtual appointments are not an emergency service. In an emergency call Rescue 1122 or Edhi 115, or go to the nearest emergency department.';

function DoctorList({ doctors, submissionId }) {
  if (!doctors.length) {
    return <p className="muted small">No doctors are available for this specialty on MedConnect yet. You can still see this type of specialist at a clinic or hospital near you.</p>;
  }
  return <ul className="doctor-list">{doctors.map((d) => <DoctorCard key={d.id} doctor={d} submissionId={submissionId} emergencyText={EMERGENCY_TEXT} />)}</ul>;
}

export default function AssessmentResult() {
  const { id } = useParams();
  const location = useLocation();
  const passed = location.state && location.state.assessment;
  const [assessment, setAssessment] = useState(passed && String(passed.id) === id ? passed : null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (assessment && String(assessment.id) === id) return;
    setError('');
    api(`/questionnaire/submissions/${encodeURIComponent(id)}`)
      .then((d) => setAssessment(d.assessment))
      .catch((e) => setError(e.status === 404 ? 'This assessment was not found.' : e.message));
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const footer = (
    <div className="actions">
      <Link className="btn" to="/symptom-checker">Start a new assessment</Link>
      <Link className="btn btn-outline" to="/dashboard">Back to dashboard</Link>
    </div>
  );

  if (error) return <div className="card narrow"><h2>Assessment</h2><div className="alert alert-error" role="alert">{error}</div>{footer}</div>;
  if (!assessment) return <p className="center-note">Loading your results...</p>;

  const a = assessment;
  const created = a.createdAt ? new Date(a.createdAt.replace(' ', 'T')).toLocaleString() : '';
  const nothing = !a.recommendations.length && !a.fallback;

  return (
    <div className="results">
      <h1>Your specialist suggestions</h1>
      {created && <p className="muted small">Assessment #{a.id} - {created}</p>}

      <SafetyNotice safety={a.safety} />
      <div className="notice notice-left">{a.disclaimer}</div>

      <p className="lead">{SUMMARY[a.confidence] || SUMMARY.none}</p>

      {a.recommendations.map((r, i) => (
        <section key={r.specialty.id} className="card rec-card">
          <div className="rec-head">
            <h2>{i === 0 ? 'Suggested: ' : 'Also consider: '}{r.specialty.name}</h2>
          </div>
          {r.specialty.description && <p className="muted">{r.specialty.description}</p>}
          <h3 className="subhead">Why this was suggested</h3>
          <ul className="reason-list">
            {r.reasons.map((x, k) => <li key={k}><strong>{x.finding}:</strong> {x.explanation}</li>)}
          </ul>
          <h3 className="subhead">Doctors on MedConnect</h3>
          <DoctorList doctors={r.doctors} submissionId={a.id} />
        </section>
      ))}

      {a.fallback && (
        <section className="card rec-card rec-fallback">
          <h2>Starting point: {a.fallback.specialty.name}</h2>
          <p>{a.fallback.explanation}</p>
          <h3 className="subhead">Doctors on MedConnect</h3>
          <DoctorList doctors={a.fallback.doctors} submissionId={a.id} />
        </section>
      )}

      {nothing && (
        <div className="card">
          <p>No suggestion could be made from your answers. Please speak to a doctor about your symptoms.</p>
        </div>
      )}

      {(a.unmatched.length > 0 || a.otherSymptomsNote) && (
        <div className="card">
          {a.unmatched.length > 0 && (
            <p className="small">These answers did not match any rule and were not used to choose a specialty: {a.unmatched.join(', ')}.</p>
          )}
          {a.otherSymptomsNote && <p className="small">{a.otherSymptomsNote}</p>}
        </div>
      )}

      {a.answers && (
        <details className="card">
          <summary>What you told us</summary>
          <dl className="details">
            <dt>Pain</dt><dd>{a.answers.painAreas.join(', ') || 'No pain'}</dd>
            <dt>Symptoms</dt><dd>{a.answers.symptoms.join(', ') || 'None selected'}</dd>
            {a.answers.otherSymptoms && (<><dt>In your words</dt><dd>{a.answers.otherSymptoms}</dd></>)}
            <dt>Duration</dt><dd>{a.answers.duration}</dd>
            <dt>Severity</dt><dd>{a.answers.severity}</dd>
            <dt>Conditions</dt><dd>{a.answers.history.join(', ') || 'None selected'}</dd>
            {a.answers.mainConcern && (<><dt>Main concern</dt><dd>{a.answers.mainConcern}</dd></>)}
          </dl>
        </details>
      )}

      <p className="small muted">Requesting an appointment shares this assessment with that doctor only. <Link to="/appointments">My appointments</Link></p>
      {footer}
    </div>
  );
}
