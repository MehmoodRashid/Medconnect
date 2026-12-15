import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';
import Field from '../../components/Field.jsx';
import PasswordInput from '../../components/PasswordInput.jsx';
import PasswordRequirements from '../../components/PasswordRequirements.jsx';
import { checkPassword } from '../../utils/passwordRules.js';
import { validateName } from '../../utils/nameRules.js';
import { formatDateTime } from '../../utils/format.js';

const ROLE_LABELS = { patient: 'Patient', doctor: 'Doctor', support_agent: 'Support agent', admin: 'Administrator' };

// Admin: list/search accounts, activate or deactivate them, and create support agent accounts.
export default function AdminUsers() {
  const { user: me } = useAuth();
  const [params, setParams] = useSearchParams();
  const role = params.get('role') || '';
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState({ type: '', text: '' });
  const [showNew, setShowNew] = useState(false);
  const [agent, setAgent] = useState({ fullName: '', email: '', password: '' });
  const [agentErrors, setAgentErrors] = useState({});
  const [busy, setBusy] = useState(false);

  const load = () => {
    const p = new URLSearchParams();
    if (role) p.set('role', role);
    if (status) p.set('status', status);
    if (q.trim()) p.set('q', q.trim());
    setError('');
    return api(`/admin/users?${p}`).then((d) => setRows(d.users)).catch((e) => setError(e.message));
  };
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [role, status, q]);

  const toggle = async (u) => {
    setNotice({ type: '', text: '' });
    try {
      await api(`/admin/users/${u.id}/status`, { method: 'POST', body: { isActive: !u.isActive } });
      setNotice({ type: 'success', text: `${u.fullName || u.email} is now ${u.isActive ? 'deactivated' : 'active'}.` });
      load();
    } catch (e) { setNotice({ type: 'error', text: e.message }); }
  };

  const createAgent = async (e) => {
    e.preventDefault();
    const errs = {};
    const nameErr = validateName(agent.fullName);
    if (nameErr) errs.fullName = nameErr;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(agent.email.trim())) errs.email = 'Enter a valid email address.';
    if (!checkPassword(agent.password).allMet) errs.password = 'The password does not meet all the requirements.';
    setAgentErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      const d = await api('/admin/staff', { method: 'POST', body: agent });
      setNotice({ type: 'success', text: `Support agent ${d.user.email} created. They confirm their email with a code the first time they log in.` });
      setAgent({ fullName: '', email: '', password: '' }); setShowNew(false); load();
    } catch (err) { setAgentErrors(err.fieldErrors || {}); setNotice({ type: 'error', text: err.message }); }
    finally { setBusy(false); }
  };

  return (
    <>
      <div className="card-head"><h1>Users</h1><button className="btn btn-sm" onClick={() => setShowNew((s) => !s)}>{showNew ? 'Cancel' : 'New support agent'}</button></div>
      {notice.text && <div className={`alert alert-${notice.type}`} role="alert">{notice.text}</div>}
      {showNew && (
        <div className="card narrow">
          <h3>New support agent</h3>
          <p className="small muted">Administrator accounts cannot be created here. Doctors and patients register themselves.</p>
          <form onSubmit={createAgent} noValidate>
            <Field label="Full name" name="agentName" error={agentErrors.fullName}><input id="agentName" value={agent.fullName} onChange={(e) => setAgent({ ...agent, fullName: e.target.value })} /></Field>
            <Field label="Email" name="agentEmail" error={agentErrors.email}><input id="agentEmail" type="email" value={agent.email} onChange={(e) => setAgent({ ...agent, email: e.target.value })} /></Field>
            <Field label="Temporary password" name="agentPassword" error={agentErrors.password}>
              <PasswordInput id="agentPassword" value={agent.password} onChange={(e) => setAgent({ ...agent, password: e.target.value })} autoComplete="new-password" strong={checkPassword(agent.password).allMet} invalid={Boolean(agentErrors.password)} />
            </Field>
            <PasswordRequirements value={agent.password} />
            <button className="btn" disabled={busy}>{busy ? 'Creating...' : 'Create account'}</button>
          </form>
        </div>
      )}
      <div className="card filters">
        <div className="grid3">
          <div className="field"><label htmlFor="u-q">Search name or email</label><input id="u-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <div className="field"><label htmlFor="u-role">Role</label>
            <select id="u-role" value={role} onChange={(e) => setParams(e.target.value ? { role: e.target.value } : {})}>
              <option value="">All roles</option>{Object.entries(ROLE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select></div>
          <div className="field"><label htmlFor="u-status">Status</label>
            <select id="u-status" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">Any</option><option value="active">Active</option><option value="inactive">Deactivated</option>
            </select></div>
        </div>
      </div>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {!rows && !error && <p>Loading...</p>}
      {rows && (
        <div className="card table-wrap">
          <table className="table">
            <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Phone</th><th>Email verified</th><th>Joined</th><th>Status</th></tr></thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan="7" className="muted">No users match.</td></tr>}
              {rows.map((u) => (
                <tr key={u.id}>
                  <td>{u.fullName || '-'}</td><td>{u.email}</td><td>{ROLE_LABELS[u.role]}</td><td>{u.phone || '-'}</td>
                  <td>{u.emailVerified ? 'Yes' : <span className="badge badge-warn">Not yet</span>}</td>
                  <td>{formatDateTime(u.createdAt)}</td>
                  <td>{u.id === me.id ? <span className="muted small">You</span>
                    : <button className={`btn btn-sm ${u.isActive ? 'btn-outline' : ''}`} onClick={() => toggle(u)}>{u.isActive ? 'Deactivate' : 'Activate'}</button>}
                    {!u.isActive && <div><span className="badge badge-danger">Deactivated</span></div>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
