import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';

export default function Layout({ children }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [unread, setUnread] = useState(0);
  const onLogout = async () => { await logout(); navigate('/'); };

  // Unread notification count, refreshed whenever the page changes.
  useEffect(() => {
    if (!user) { setUnread(0); return; }
    api('/notifications?limit=1').then((d) => setUnread(d.unreadCount)).catch(() => {});
  }, [user, location.pathname]);

  const bell = <Link to="/notifications">Notifications{unread > 0 && <span className="nav-count" aria-label={`${unread} unread`}>{unread}</span>}</Link>;

  return (
    <>
      <header className="nav">
        <Link to="/" className="brand">Med<span>Connect</span></Link>
        <nav>
          {!user && (<><Link to="/login">Log in</Link><Link to="/register" className="btn btn-sm">Register</Link></>)}
          {user?.role === 'patient' && (<><Link to="/dashboard">Dashboard</Link><Link to="/symptom-checker">Symptom checker</Link><Link to="/doctors">Doctors</Link><Link to="/medicines">Medicines</Link><Link to="/appointments">Appointments</Link><Link to="/support">Support</Link>{bell}<Link to="/profile">My profile</Link></>)}
          {user?.role === 'doctor' && (<><Link to="/doctor/dashboard">Dashboard</Link><Link to="/doctor/appointments">Appointments</Link><Link to="/doctor/availability">Availability</Link>{bell}<Link to="/doctor/profile">My profile</Link></>)}
          {user?.role === 'support_agent' && (<><Link to="/agent">Support queue</Link><Link to="/medicines">Medicines</Link>{bell}</>)}
          {user?.role === 'admin' && (<><Link to="/admin">Overview</Link><Link to="/admin/users">Users</Link><Link to="/admin/doctors">Doctors</Link><Link to="/admin/appointments">Appointments</Link><Link to="/admin/support">Support</Link><Link to="/admin/catalogue">Medicines</Link>{bell}</>)}
          {user && <span className="nav-user small muted">{user.fullName || user.email}</span>}
          {user && <button className="link-btn" onClick={onLogout}>Log out</button>}
        </nav>
      </header>
      <main className="container">{children}</main>
      <footer className="footer">
        MedConnect is a pre-assessment and decision-support prototype. It does not provide a medical diagnosis.
        In an emergency, contact local emergency services immediately.
      </footer>
    </>
  );
}
