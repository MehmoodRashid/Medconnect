import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../../api/client.js';
import StatusBadge from '../../components/StatusBadge.jsx';
import { slotLabel } from '../../utils/format.js';

const TABS = [
  ['requests', 'Requests'],
  ['upcoming', 'Upcoming'],
  ['awaiting', 'Awaiting completion'],
  ['completed', 'Completed'],
  ['cancelled', 'Cancelled / rescheduled'],
  ['all', 'All'],
];
const EMPTY = {
  requests: 'No pending appointment requests.',
  upcoming: 'No upcoming appointments.',
  awaiting: 'Nothing to complete. Scheduled appointments appear here after their start time.',
  completed: 'No completed appointments yet.',
  cancelled: 'No cancelled or rescheduled appointments.',
  all: 'You have no appointments yet. Patients can request appointments in your free time slots.',
};

export default function DoctorAppointments() {
  const location = useLocation();
  const navigate = useNavigate();
  const params = new URLSearchParams(location.search || window.location.search);
  const view = TABS.some(([k]) => k === params.get('view')) ? params.get('view') : 'requests';
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setRows(null); setError('');
    api(`/doctor/appointments?view=${view}`).then((d) => setRows(d.appointments)).catch((e) => setError(e.message));
  }, [view]);

  return (
    <div className="card">
      <h2>Appointments</h2>
      <div className="tabs" role="tablist">
        {TABS.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={view === k} className={`tab${view === k ? ' active' : ''}`}
            onClick={() => navigate(`/doctor/appointments?view=${k}`)}>{label}</button>
        ))}
      </div>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {!rows && !error && <p>Loading...</p>}
      {rows && rows.length === 0 && <p className="muted">{EMPTY[view]}</p>}
      {rows && rows.length > 0 && (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Date and time</th><th>Patient</th><th>Status</th><th>Type</th><th>Assessment</th><th /></tr></thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.id}>
                  <td>{slotLabel(a)}{a.status === 'Requested' && a.isPast && <div className="small error">Time has passed</div>}</td>
                  <td>{a.patientName}</td>
                  <td><StatusBadge value={a.status} /></td>
                  <td>Virtual</td>
                  <td>{a.hasAssessment ? 'Attached' : <span className="muted">None</span>}</td>
                  <td><Link to={`/doctor/appointments/${a.id}`}>Open</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
