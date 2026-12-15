import { useEffect, useState } from 'react';
import { api } from '../../api/client.js';
import StatusBadge from '../../components/StatusBadge.jsx';
import { slotLabel } from '../../utils/format.js';

// Admin: all appointments (who, when, status). Medical details are not shown here.
export default function AdminAppointments() {
  const [status, setStatus] = useState('');
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { setRows(null); setError(''); api(`/admin/appointments${status ? `?status=${status}` : ''}`).then((d) => setRows(d.appointments)).catch((e) => setError(e.message)); }, [status]);

  return (
    <>
      <h1>Appointments</h1>
      <div className="tabs" role="tablist">
        {['', 'Requested', 'Scheduled', 'Completed', 'Cancelled', 'Rescheduled'].map((s) => (
          <button key={s || 'all'} role="tab" aria-selected={status === s} className={`tab${status === s ? ' active' : ''}`} onClick={() => setStatus(s)}>{s || 'All'}</button>
        ))}
      </div>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {!rows && !error && <p>Loading...</p>}
      {rows && (
        <div className="card table-wrap">
          <table className="table">
            <thead><tr><th>#</th><th>When</th><th>Patient</th><th>Doctor</th><th>Status</th></tr></thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan="5" className="muted">No appointments.</td></tr>}
              {rows.map((a) => (
                <tr key={a.id}>
                  <td>{a.id}</td><td>{slotLabel(a)}</td><td>{a.patientName}</td>
                  <td>{a.doctorName}<div className="small muted">{a.specialtyName}</div></td>
                  <td><StatusBadge value={a.status} />{a.cancellationReason && <div className="small muted">{a.cancellationReason}</div>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
