import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { formatDate, formatTime } from '../utils/format.js';

// "Request appointment" inside a doctor card. Attaching the assessment lets this doctor read it.
export default function BookAppointment({ doctor, submissionId, emergencyText }) {
  const [open, setOpen] = useState(false);
  const [slots, setSlots] = useState(null);
  const [error, setError] = useState('');
  const [slotId, setSlotId] = useState('');
  const [reason, setReason] = useState('');
  const [attach, setAttach] = useState(true);
  const [busy, setBusy] = useState(false);
  const [booked, setBooked] = useState(null);

  const start = () => {
    setOpen(true); setError(''); setSlots(null);
    api(`/doctors/${doctor.id}/slots`).then((d) => setSlots(d.slots)).catch((e) => setError(e.message));
  };
  const submit = async () => {
    setBusy(true); setError('');
    try {
      const d = await api('/appointments', { method: 'POST', body: { availabilityId: Number(slotId), submissionId: attach ? submissionId : null, reason: reason.trim() || null } });
      setBooked(d.appointment);
    } catch (e) {
      setError(e.message);
      if (e.status === 409) start(); // slot taken meanwhile: reload the list
    } finally { setBusy(false); }
  };

  if (booked) {
    return <div className="alert alert-success small">Request sent for {formatDate(booked.slotDate)} at {formatTime(booked.startTime)}. The doctor will confirm it. <Link to="/appointments">My appointments</Link></div>;
  }
  if (!open) return doctor.openSlots > 0 ? <button type="button" className="btn btn-sm" onClick={start}>Request appointment</button> : null;

  return (
    <div className="booking">
      <p className="small notice notice-left">{emergencyText}</p>
      {error && <div className="alert alert-error small" role="alert">{error}</div>}
      {!slots && !error && <p className="small">Loading free times...</p>}
      {slots && slots.length === 0 && <p className="small muted">No free times left with this doctor.</p>}
      {slots && slots.length > 0 && (
        <>
          <label className="small" htmlFor={`slot-${doctor.id}`}>Choose a time</label>
          <select id={`slot-${doctor.id}`} value={slotId} onChange={(e) => setSlotId(e.target.value)}>
            <option value="">Select...</option>
            {slots.map((s) => <option key={s.id} value={s.id}>{formatDate(s.slotDate)}, {formatTime(s.startTime)}-{formatTime(s.endTime)}</option>)}
          </select>
          <label className="small" htmlFor={`reason-${doctor.id}`}>Note for the doctor (optional)</label>
          <textarea id={`reason-${doctor.id}`} rows="2" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          {submissionId && (
            <label className="small check-inline">
              <input type="checkbox" checked={attach} onChange={(e) => setAttach(e.target.checked)} /> Share this symptom assessment with the doctor
            </label>
          )}
          <div className="actions">
            <button type="button" className="btn btn-sm" disabled={!slotId || busy} onClick={submit}>{busy ? 'Sending...' : 'Send request'}</button>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </>
      )}
    </div>
  );
}
