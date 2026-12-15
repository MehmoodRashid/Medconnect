import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import StatusBadge from '../components/StatusBadge.jsx';
import { slotLabel } from '../utils/format.js';

// The patient's own appointments, with cancellation of upcoming ones.
export default function PatientAppointments() {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [cancelling, setCancelling] = useState(null);
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState({ type: '', text: '' });

  const load = () => {
    setError('');
    api('/appointments').then((d) => setRows(d.appointments)).catch((e) => setError(e.message));
  };
  useEffect(load, []);

  const cancel = async (id) => {
    setMessage({ type: '', text: '' });
    try {
      await api(`/appointments/${id}/cancel`, { method: 'POST', body: { reason: reason.trim() || null } });
      setCancelling(null); setReason('');
      setMessage({ type: 'success', text: 'Appointment cancelled. The doctor has been notified.' });
      load();
    } catch (e) { setMessage({ type: 'error', text: e.message }); }
  };

  return (
    <div className="card">
      <h2>My appointments</h2>
      <div className="notice notice-left">Virtual appointments are not an emergency service. In an emergency call Rescue 1122 or Edhi 115, or go to the nearest emergency department.</div>
      {message.text && <div className={`alert alert-${message.type}`} role="alert">{message.text}</div>}
      {error && <div className="alert alert-error" role="alert">{error} <button className="link-btn" onClick={load}>Try again</button></div>}
      {!rows && !error && <p>Loading...</p>}
      {rows && rows.length === 0 && <p className="muted">You have no appointments yet. Use the <Link to="/symptom-checker">symptom checker</Link> to find a suitable doctor.</p>}
      {rows && rows.length > 0 && (
        <ul className="appt-list">
          {rows.map((a) => (
            <li key={a.id}>
              <div className="appt-main">
                <strong>{slotLabel(a)}</strong> <StatusBadge value={a.status} />
                <div>{a.doctorName} &middot; {a.specialtyName} {a.doctorIsDemo && <span className="badge badge-demo">DEMO ACCOUNT</span>}</div>
                <div className="small muted">{a.meeting.message}</div>
                {a.cancellationReason && <div className="small">Reason: {a.cancellationReason} ({a.cancelledByRole === 'patient' ? 'cancelled by you' : 'cancelled by the doctor'})</div>}
                {a.status === 'Rescheduled' && <div className="small">This appointment was moved to a new time (see the newer entry).</div>}
              </div>
              {(a.status === 'Requested' || a.status === 'Scheduled') && !a.isPast && (
                cancelling === a.id ? (
                  <div className="appt-cancel">
                    <input aria-label="Reason (optional)" placeholder="Reason (optional)" value={reason} maxLength={255} onChange={(e) => setReason(e.target.value)} />
                    <button className="btn btn-sm btn-danger" onClick={() => cancel(a.id)}>Confirm cancellation</button>
                    <button className="btn btn-outline btn-sm" onClick={() => setCancelling(null)}>Keep</button>
                  </div>
                ) : <button className="btn btn-outline btn-sm" onClick={() => { setCancelling(a.id); setReason(''); }}>Cancel</button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
