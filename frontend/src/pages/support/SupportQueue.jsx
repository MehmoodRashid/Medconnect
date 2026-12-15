import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { formatDateTime } from '../../utils/format.js';
import { CATEGORY_LABELS, STATUS_CLASS } from '../../utils/support.js';

const VIEWS = [['open', 'Open'], ['new', 'Unassigned'], ['mine', 'Assigned to me'], ['escalated', 'Escalated'], ['closed', 'Resolved / closed'], ['all', 'All']];

// Support queue for support agents (/agent) and admins (/admin/support).
export default function SupportQueue() {
  const { user } = useAuth();
  const base = user.role === 'admin' ? '/admin/support' : '/agent/requests';
  const views = user.role === 'admin' ? VIEWS.filter(([k]) => k !== 'mine') : VIEWS;
  const [view, setView] = useState('open');
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setRows(null); setError('');
    api(`/support/requests?view=${view}`).then((d) => setRows(d.requests)).catch((e) => setError(e.message));
  }, [view]);

  return (
    <>
      <h1>{user.role === 'admin' ? 'Support requests' : 'Support queue'}</h1>
      <div className="tabs" role="tablist">
        {views.map(([k, label]) => <button key={k} role="tab" aria-selected={view === k} className={`tab${view === k ? ' active' : ''}`} onClick={() => setView(k)}>{label}</button>)}
      </div>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {!rows && !error && <p>Loading...</p>}
      {rows && rows.length === 0 && <div className="card"><p className="muted">No requests in this view.</p></div>}
      {rows && rows.length > 0 && (
        <div className="card table-wrap">
          <table className="table">
            <thead><tr><th>#</th><th>Patient</th><th>Topic</th><th>Status</th><th>Handled by</th><th>Updated</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td><Link to={`${base}/${r.id}`}>#{r.id}</Link></td>
                  <td>{r.patientName}</td>
                  <td><Link to={`${base}/${r.id}`}>{CATEGORY_LABELS[r.category] || r.category}</Link><div className="small muted">{r.messageCount} message{r.messageCount === 1 ? '' : 's'}</div></td>
                  <td><span className={`badge ${STATUS_CLASS[r.status] || 'badge-muted'}`}>{r.status}</span></td>
                  <td>{r.assignedAgentName || <span className="muted">-</span>}{r.escalatedDoctorName && <div className="small muted">Doctor: {r.escalatedDoctorName}</div>}</td>
                  <td>{formatDateTime(r.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
