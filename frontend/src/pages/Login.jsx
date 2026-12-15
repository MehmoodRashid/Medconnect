import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth, homePath } from '../context/AuthContext.jsx';
import Field from '../components/Field.jsx';
import PasswordInput from '../components/PasswordInput.jsx';
import OtpVerification from '../components/OtpVerification.jsx';

// Two-step login for every role: email + password, then the 6-digit code sent to the email.
export default function Login() {
  const { login, sessionMessage } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ email: '', password: '' });
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [challenge, setChallenge] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    setMessage('');
    const errs = {};
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.email.trim())) errs.email = 'Enter a valid email address.';
    if (!form.password) errs.password = 'Enter your password.';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      const c = await login(form.email, form.password);
      setChallenge(c);
    } catch (err) {
      setMessage(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (challenge) {
    return (
      <div className="card narrow">
        <OtpVerification challenge={challenge} onVerified={(user) => navigate(homePath(user.role))}
          onBack={() => { setChallenge(null); setForm({ ...form, password: '' }); }} />
      </div>
    );
  }

  return (
    <div className="card narrow">
      <h2>Log in</h2>
      {!message && sessionMessage && <div className="alert alert-warn" role="alert">{sessionMessage}</div>}
      {message && <div className="alert alert-error" role="alert">{message}</div>}
      <form onSubmit={submit} noValidate>
        <Field label="Email" name="email" error={errors.email}><input id="email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} autoComplete="email" /></Field>
        <Field label="Password" name="password" error={errors.password}><PasswordInput id="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} autoComplete="current-password" invalid={Boolean(errors.password)} /></Field>
        <button className="btn btn-block" disabled={busy}>{busy ? 'Checking...' : 'Log in'}</button>
      </form>
      <p className="small muted">After your password, we email you a 6-digit code to finish logging in.</p>
      <p className="muted">New patient? <Link to="/register">Create an account</Link> &middot; Doctor? <Link to="/register/doctor">Register as a doctor</Link></p>
    </div>
  );
}
