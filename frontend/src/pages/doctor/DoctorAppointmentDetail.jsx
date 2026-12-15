import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import Field from '../../components/Field.jsx';
import { formatDateTime, slotLabel } from '../../utils/format.js';

// One appointment: details, the patient information this doctor is allowed to see
// (decided by the backend), the attached assessment and the available actions.
function Assessment({ a }) {
  const ans = a.answers;
  return (
    <div className="card">
      <h3>Patient assessment <span className="muted small">submitted {formatDateTime(a.createdAt)}</span></h3>
      <p className="notice notice-left small">{a.note}</p>
      {a.safety && a.safety.level && (
        <div className={`alert ${a.safety.level === 'emergency' ? 'alert-error' : 'alert-warn'}`}>
          <strong>Safety screening at submission: {a.safety.level}{a.safety.crisis ? ' (crisis support shown)' : ''}</strong>
          <ul>{a.safety.reasons.map((r) => <li key={r.key}>{r.message}</li>)}</ul>
        </div>
      )}
      <dl className="details">
        <dt>Main complaint</dt><dd>{a.mainComplaint}</dd>
        <dt>Pain</dt><dd>{ans.painAreas.join(', ') || 'No pain reported'}</dd>
        <dt>Symptoms</dt><dd>{ans.symptoms.join(', ') || 'None selected'}</dd>
        {ans.otherSymptoms && (<><dt>In their words</dt><dd>{ans.otherSymptoms}</dd></>)}
        <dt>Duration</dt><dd>{ans.duration}</dd>
        <dt>Severity</dt><dd>{ans.severity}</dd>
        <dt>Conditions</dt><dd>{ans.history.join(', ') || 'None selected'}</dd>
        {ans.mainConcern && ans.mainConcern !== a.mainComplaint && (<><dt>Main concern</dt><dd>{ans.mainConcern}</dd></>)}
      </dl>
      {ans.followUps && ans.followUps.length > 0 && (
        <>
          <h4 className="subhead">Safety follow-up answers</h4>
          <ul className="reason-list">{ans.followUps.map((f, i) => <li key={i}>{f.question} <strong>{f.answer}</strong></li>)}</ul>
        </>
      )}
      <h4 className="subhead">Rule-based specialty suggestion</h4>
      {a.recommendations.length === 0 && !a.fallback && <p className="muted">No specialty was suggested.</p>}
      {a.recommendations.map((r) => (
        <div key={r.specialty.id} className="suggestion">
          <strong>{r.specialty.name}</strong>
          <ul className="reason-list">{r.reasons.map((x, i) => <li key={i}><em>{x.finding}:</em> {x.explanation}</li>)}</ul>
        </div>
      ))}
      {a.fallback && <p><strong>Fallback: {a.fallback.specialty.name}</strong>. {a.fallback.explanation}</p>}
      {a.unmatched.length > 0 && <p className="small muted">Not matched by any rule: {a.unmatched.join(', ')}</p>}
    </div>
  );
}

export default function DoctorAppointmentDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [profile, setProfile] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState({ type: '', text: '' });
  const [busy, setBusy] = useState(false);
  const [panel, setPanel] = useState(''); // '' | 'cancel' | 'reschedule'
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState('');
  const [freeSlots, setFreeSlots] = useState(null);
  const [newSlot, setNewSlot] = useState('');

  const load = () => {
    setError('');
    api(`/doctor/appointments/${encodeURIComponent(id)}`).then(setData)
      .catch((e) => setError(e.status === 404 ? 'Appointment not found.' : e.message));
  };
  useEffect(() => {
    // After a reschedule we already hold the new appointment: no reload, no "Loading..." flash.
    if (data && String(data.appointment.id) === String(id)) return;
    setData(null); setPanel(''); load();
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { api('/doctor/profile').then((d) => setProfile(d.profile)).catch(() => {}); }, []);

  const act = async (action, body) => {
    setBusy(true); setMessage({ type: '', text: '' }); setReasonError('');
    try {
      const d = await api(`/doctor/appointments/${data.appointment.id}/${action}`, { method: 'POST', body: body || {} });
      const text = { accept: 'Appointment confirmed. The patient has been notified.', cancel: 'Appointment cancelled. The patient has been notified.', complete: 'Appointment marked as completed.', reschedule: 'Appointment rescheduled. The patient has been notified.' }[action];
      setPanel(''); setReason(''); setNewSlot('');
      setData(d);
      if (d.appointment.id !== data.appointment.id) navigate(`/doctor/appointments/${d.appointment.id}`);
      setMessage({ type: 'success', text });
    } catch (e) {
      if (e.fieldErrors && e.fieldErrors.reason) setReasonError(e.fieldErrors.reason);
      setMessage({ type: 'error', text: e.message });
    } finally { setBusy(false); }
  };

  const openReschedule = () => {
    setPanel('reschedule'); setFreeSlots(null);
    api('/doctor/availability?days=90')
      .then((d) => setFreeSlots(d.slots.filter((s) => s.state === 'free' && !s.isPast && s.id !== data.appointment.availabilityId)))
      .catch((e) => setMessage({ type: 'error', text: e.message }));
  };

  if (error) return <div className="card narrow"><h2>Appointment</h2><div className="alert alert-error" role="alert">{error}</div><Link to="/doctor/appointments">Back to appointments</Link></div>;
  if (!data) return <p className="center-note">Loading appointment...</p>;

  const a = data.appointment;
  const perms = profile ? profile.permissions : { canAcceptAppointments: false, canReschedule: false };
  const active = a.status === 'Requested' || a.status === 'Scheduled';

  return (
    <>
      <p><Link to="/doctor/appointments">&larr; All appointments</Link></p>
      <div className="card">
        <div className="card-head">
          <h2>Appointment #{a.id}</h2>
          <StatusBadge value={a.status} />
        </div>
        {message.text && <div className={`alert alert-${message.type}`} role="alert">{message.text}</div>}
        <dl className="details">
          <dt>Date and time</dt><dd>{slotLabel(a)}{a.isPast && active && <span className="small muted"> (time has passed)</span>}</dd>
          <dt>Patient</dt><dd>{a.patientName}</dd>
          <dt>Type</dt><dd>Virtual consultation</dd>
          <dt>Video link</dt><dd className="muted">Not configured yet. Video consultation integration is planned.</dd>
          <dt>Requested</dt><dd>{formatDateTime(a.createdAt)}</dd>
          {a.reason && (<><dt>Patient's note</dt><dd>{a.reason}</dd></>)}
          {a.cancellationReason && (<><dt>Cancellation reason</dt><dd>{a.cancellationReason} <span className="muted small">({a.cancelledByRole === 'doctor' ? 'by you' : 'by the patient'})</span></dd></>)}
          {a.rescheduledFromId && (<><dt>Moved from</dt><dd><Link to={`/doctor/appointments/${a.rescheduledFromId}`}>Appointment #{a.rescheduledFromId}</Link></dd></>)}
          {a.rescheduledToId && (<><dt>Moved to</dt><dd><Link to={`/doctor/appointments/${a.rescheduledToId}`}>Appointment #{a.rescheduledToId}</Link></dd></>)}
        </dl>

        {active && (
          <div className="actions">
            {a.status === 'Requested' && (
              <button className="btn" disabled={busy || !perms.canAcceptAppointments || a.isPast} onClick={() => act('accept')}
                title={!perms.canAcceptAppointments ? 'Your account must be verified first' : undefined}>Accept request</button>
            )}
            {a.status === 'Scheduled' && a.isPast && <button className="btn" disabled={busy} onClick={() => act('complete')}>Mark as completed</button>}
            {perms.canReschedule && <button className="btn btn-outline" disabled={busy} onClick={openReschedule}>Reschedule</button>}
            <button className="btn btn-outline btn-danger" disabled={busy} onClick={() => setPanel('cancel')}>{a.status === 'Requested' ? 'Decline request' : 'Cancel appointment'}</button>
          </div>
        )}
        {active && !perms.canAcceptAppointments && profile && (
          <p className="small muted">Your account is {profile.verificationStatus}: you cannot accept or reschedule appointments until an administrator verifies you.</p>
        )}

        {panel === 'cancel' && (
          <div className="panel">
            <Field label="Reason (shown to the patient)" name="reason" error={reasonError}>
              <textarea id="reason" rows="2" maxLength={255} value={reason} onChange={(e) => setReason(e.target.value)} />
            </Field>
            <div className="actions">
              <button className="btn btn-danger" disabled={busy} onClick={() => act('cancel', { reason })}>{a.status === 'Requested' ? 'Decline' : 'Cancel appointment'}</button>
              <button className="btn btn-outline" onClick={() => setPanel('')}>Keep appointment</button>
            </div>
          </div>
        )}
        {panel === 'reschedule' && (
          <div className="panel">
            <h4 className="subhead">Choose one of your free time slots</h4>
            {!freeSlots && <p>Loading your free slots...</p>}
            {freeSlots && freeSlots.length === 0 && <p className="muted">You have no free future slots. <Link to="/doctor/availability">Add availability</Link> first.</p>}
            {freeSlots && freeSlots.length > 0 && (
              <select aria-label="New time slot" value={newSlot} onChange={(e) => setNewSlot(e.target.value)}>
                <option value="">Select a time...</option>
                {freeSlots.map((s) => <option key={s.id} value={s.id}>{slotLabel(s)}</option>)}
              </select>
            )}
            <div className="actions">
              <button className="btn" disabled={busy || !newSlot} onClick={() => act('reschedule', { availabilityId: Number(newSlot) })}>Move appointment</button>
              <button className="btn btn-outline" onClick={() => setPanel('')}>Close</button>
            </div>
            <p className="small muted">The old appointment is kept in the history as "Rescheduled" and the patient is notified.</p>
          </div>
        )}
      </div>

      {!data.access.allowed && <div className="card"><p className="muted">{data.access.reason}</p></div>}
      {data.patient && (
        <div className="card">
          <h3>Patient</h3>
          <dl className="details">
            <dt>Name</dt><dd>{data.patient.fullName}</dd>
            <dt>Age</dt><dd>{data.patient.age ?? 'Unknown'}</dd>
            <dt>Gender</dt><dd>{data.patient.gender.replaceAll('_', ' ')}</dd>
            <dt>Known conditions</dt><dd>{data.patient.knownConditions || <span className="muted">None recorded</span>}</dd>
            <dt>Allergies</dt><dd>{data.patient.allergies || <span className="muted">None recorded</span>}</dd>
          </dl>
          <p className="small muted">You can see this because the patient requested an appointment with you, {user.fullName}. Contact details are not shared.</p>
        </div>
      )}
      {data.access.allowed && !data.assessment && <div className="card"><p className="muted">The patient did not attach a symptom assessment to this appointment.</p></div>}
      {data.assessment && <Assessment a={data.assessment} />}
    </>
  );
}
