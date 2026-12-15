import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api/client.js';

const ROLE_LABELS = { patient: 'Patients', doctor: 'Doctors', support_agent: 'Support agents', admin: 'Administrators' };

// Admin home: counts across users, doctor verification, appointments, support and the catalogue.
export default function AdminOverview() {
  const [o, setO] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api('/admin/overview').then((d) => setO(d.overview)).catch((e) => setError(e.message)); }, []);
  if (error) return <div className="alert alert-error" role="alert">{error}</div>;
  if (!o) return <p className="center-note">Loading...</p>;
  const stat = (label, value, to) => (
    <div className="stat" key={label}><div className="stat-value">{value}</div><div className="stat-label">{to ? <Link to={to}>{label}</Link> : label}</div></div>
  );
  return (
    <>
      <h1>Administration</h1>
      {o.doctors.unverified > 0 && <div className="alert alert-warn"><Link to="/admin/doctors">{o.doctors.unverified} doctor{o.doctors.unverified === 1 ? '' : 's'} waiting for verification</Link></div>}
      <div className="card"><h3>Accounts</h3>
        <div className="stats">{Object.entries(ROLE_LABELS).map(([r, label]) => stat(label, o.users[r].active, `/admin/users?role=${r}`))}</div>
        <p className="small muted">Active accounts. Email not yet verified: {Object.values(o.users).reduce((s, u) => s + u.unverifiedEmail, 0)}.</p>
      </div>
      <div className="card"><h3>Doctors</h3>
        <div className="stats">{stat('Verified', o.doctors.verified)}{stat('Awaiting verification', o.doctors.unverified, '/admin/doctors')}{stat('Not approved', o.doctors.rejected)}{stat('Demo', o.doctors.demo)}</div>
      </div>
      <div className="card"><h3>Appointments</h3>
        <div className="stats">{Object.entries(o.appointments).map(([s, v]) => stat(s, v, '/admin/appointments'))}</div>
      </div>
      <div className="card"><h3>Support</h3>
        <div className="stats">{stat('Open requests', o.support.open, '/admin/support')}{stat('Unassigned', o.support.unassigned, '/admin/support')}{stat('All time', o.support.total)}</div>
      </div>
      <div className="card"><h3>Medicine catalogue</h3>
        <div className="stats">{stat('Medicines', o.catalogue.medicines, '/admin/catalogue')}{stat('Vendors', o.catalogue.vendors, '/admin/catalogue')}{stat('Prices', o.catalogue.prices)}{stat(`Older than ${o.catalogue.staleAfterDays} days`, o.catalogue.stalePrices)}</div>
      </div>
    </>
  );
}
