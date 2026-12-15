import { useEffect, useState } from 'react';
import { api } from '../../api/client.js';
import StatusBadge from '../../components/StatusBadge.jsx';
import { formatDateTime } from '../../utils/format.js';

// Admin: review doctor registrations and verify or reject them. Demo doctors cannot be changed.
export default function AdminDoctors() {
  const [status, setStatus] = useState('unverified');
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState({ type: '', text: '' });
  const [busyId, setBusyId] = useState(null);

  const load = () => { setError(''); api(`/admin/doctors${status ? `?status=${status}` : ''}`).then((d) => setRows(d.doctors)).catch((e) => setError(e.message)); };
  useEffect(load, [status]);

  const decide = async (d, decision) => {
    setBusyId(d.id); setNotice({ type: '', text: '' });
    try {
      await api(`/admin/doctors/${d.id}/verification`, { method: 'POST', body: { status: decision } });
      setNotice({ type: 'success', text: `${d.fullName} is now ${decision === 'verified' ? 'verified' : 'marked as not approved'}. The doctor has been notified.` });
      load();
    } catch (e) { setNotice({ type: 'error', text: e.message }); }
    finally { setBusyId(null); }
  };

  return (
    <>
      <h1>Doctor verification</h1>
      <p className="muted small">Check each licence / registration number with the medical council before verifying. Only verified doctors are shown to patients.</p>
      <div className="tabs" role="tablist">
        {[['unverified', 'Awaiting verification'], ['verified', 'Verified'], ['rejected', 'Not approved'], ['demo', 'Demo'], ['', 'All']].map(([k, label]) => (
          <button key={k || 'all'} role="tab" aria-selected={status === k} className={`tab${status === k ? ' active' : ''}`} onClick={() => setStatus(k)}>{label}</button>
        ))}
      </div>
      {notice.text && <div className={`alert alert-${notice.type}`} role="alert">{notice.text}</div>}
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {!rows && !error && <p>Loading...</p>}
      {rows && rows.length === 0 && <div className="card"><p className="muted">No doctors in this list.</p></div>}
      {rows && rows.length > 0 && (
        <div className="card table-wrap">
          <table className="table">
            <thead><tr><th>Doctor</th><th>Specialty</th><th>Licence no.</th><th>Contact</th><th>Registered</th><th>Status</th><th /></tr></thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.id}>
                  <td><strong>{d.fullName}</strong><div className="small muted">{d.qualifications}</div>{d.experienceYears != null && <div className="small">{d.experienceYears} yrs</div>}</td>
                  <td>{d.specialtyName}</td>
                  <td>{d.licenseNumber || '-'}</td>
                  <td>{d.email}<div className="small">{d.phone || ''}</div></td>
                  <td>{formatDateTime(d.createdAt)}</td>
                  <td><StatusBadge value={d.verificationStatus} />{!d.isActive && <div><span className="badge badge-danger">Deactivated</span></div>}</td>
                  <td className="actions">
                    {d.verificationStatus !== 'demo' && d.verificationStatus !== 'verified' && <button className="btn btn-sm" disabled={busyId === d.id} onClick={() => decide(d, 'verified')}>Verify</button>}
                    {d.verificationStatus !== 'demo' && d.verificationStatus !== 'rejected' && <button className="btn btn-outline btn-sm" disabled={busyId === d.id} onClick={() => decide(d, 'rejected')}>Reject</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
