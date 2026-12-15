import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api/client.js';
import StatusBadge from '../../components/StatusBadge.jsx';
import VerificationNotice from '../../components/VerificationNotice.jsx';
import NotificationList from '../../components/NotificationList.jsx';
import { slotLabel } from '../../utils/format.js';

// Doctor home page. Every number comes from GET /api/doctor/dashboard (the doctor's own data only).
function AppointmentTable({ rows, empty }) {
  if (!rows.length) return <p className="muted">{empty}</p>;
  return (
    <div className="table-wrap">
      <table className="table">
        <thead><tr><th>Date and time</th><th>Patient</th><th>Status</th><th>Assessment</th><th /></tr></thead>
        <tbody>
          {rows.map((a) => (
            <tr key={a.id}>
              <td>{slotLabel(a)}</td>
              <td>{a.patientName}</td>
              <td><StatusBadge value={a.status} /></td>
              <td>{a.hasAssessment ? 'Attached' : <span className="muted">None</span>}</td>
              <td><Link to={`/doctor/appointments/${a.id}`}>Open</Link></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function DoctorDashboard() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  const load = () => {
    setError('');
    api('/doctor/dashboard').then((d) => setData(d.dashboard)).catch((e) => setError(e.message));
  };
  useEffect(load, []);

  const markRead = async (id) => {
    await api(`/notifications/${id}/read`, { method: 'POST' }).catch(() => {});
    load();
  };

  if (error) {
    return (
      <div className="card narrow">
        <h2>Doctor dashboard</h2>
        <div className="alert alert-error" role="alert">{error}</div>
        <button className="btn" onClick={load}>Try again</button>
      </div>
    );
  }
  if (!data) return <p className="center-note">Loading your dashboard...</p>;

  const { profile: p, counts: c } = data;
  const stats = [
    ['Total appointments', c.total, '/doctor/appointments?view=all'],
    ['Pending requests', c.requested, '/doctor/appointments?view=requests'],
    ['Upcoming', c.upcoming, '/doctor/appointments?view=upcoming'],
    ['Awaiting completion', c.awaitingCompletion, '/doctor/appointments?view=awaiting'],
    ['Completed', c.completed, '/doctor/appointments?view=completed'],
    ['Cancelled', c.cancelled, '/doctor/appointments?view=cancelled'],
    ['Free time slots', c.openSlots, '/doctor/availability'],
  ];

  return (
    <>
      <h1>Welcome, {p.fullName}</h1>
      <VerificationNotice status={p.verificationStatus} />

      <div className="stats">
        {stats.map(([label, value, to]) => (
          <Link key={label} to={to} className="stat">
            <span className="stat-value">{value}</span>
            <span className="stat-label">{label}</span>
          </Link>
        ))}
      </div>

      <div className="dash-grid">
        <div className="dash-main">
          <div className="card">
            <div className="card-head"><h3>Pending appointment requests</h3><Link to="/doctor/appointments?view=requests">View all</Link></div>
            <AppointmentTable rows={data.pendingRequests} empty="No pending requests." />
          </div>
          <div className="card">
            <div className="card-head"><h3>Upcoming appointments</h3><Link to="/doctor/appointments?view=upcoming">View all</Link></div>
            <AppointmentTable rows={data.upcoming} empty="No upcoming appointments." />
          </div>
        </div>
        <div className="dash-side">
          <div className="card">
            <h3>My profile</h3>
            <dl className="details details-compact">
              <dt>Specialty</dt><dd>{p.specialtyName}</dd>
              <dt>Status</dt><dd><StatusBadge value={p.verificationStatus} /></dd>
              <dt>Qualifications</dt><dd>{p.qualifications}</dd>
              <dt>Licence no.</dt><dd>{p.licenseNumber || <span className="muted">Not provided</span>}</dd>
              <dt>Consultations</dt><dd>Virtual</dd>
            </dl>
            <Link to="/doctor/profile" className="btn btn-outline btn-sm">Edit profile</Link>
          </div>
          <div className="card">
            <h3>Quick actions</h3>
            <div className="quick-actions">
              <Link className="btn btn-sm" to="/doctor/availability">Manage availability</Link>
              <Link className="btn btn-outline btn-sm" to="/doctor/appointments?view=requests">Review requests</Link>
              <Link className="btn btn-outline btn-sm" to="/doctor/appointments?view=awaiting">Complete appointments</Link>
            </div>
          </div>
          <div className="card">
            <div className="card-head">
              <h3>Recent notifications {data.unreadNotifications > 0 && <span className="badge badge-warn">{data.unreadNotifications} unread</span>}</h3>
              <Link to="/notifications">View all</Link>
            </div>
            <NotificationList notifications={data.notifications} onRead={markRead} />
          </div>
        </div>
      </div>
    </>
  );
}
