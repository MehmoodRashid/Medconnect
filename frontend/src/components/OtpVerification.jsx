import { useEffect, useRef, useState } from 'react';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';

// Second step of login / sign-up: the 6-digit code emailed to the user.
// challenge = { challengeId, purpose, email (masked), expiresInSeconds, resendInSeconds }
const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export default function OtpVerification({ challenge: initial, onVerified, onBack }) {
  const { verifyOtp } = useAuth();
  const [challenge, setChallenge] = useState(initial);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [sentAt, setSentAt] = useState(Date.now());
  const inputRef = useRef(null);

  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  useEffect(() => { if (inputRef.current) inputRef.current.focus(); }, []);

  const elapsed = Math.floor((now - sentAt) / 1000);
  const expiresIn = Math.max(0, challenge.expiresInSeconds - elapsed);
  const resendIn = Math.max(0, challenge.resendInSeconds - elapsed);

  const submit = async (e) => {
    e.preventDefault();
    setError(''); setInfo('');
    if (!/^\d{6}$/.test(code)) return setError('Enter the 6-digit code from the email.');
    setBusy(true);
    try {
      const user = await verifyOtp(challenge.challengeId, code);
      onVerified(user);
    } catch (err) {
      setError(err.message);
      setCode('');
      if (inputRef.current) inputRef.current.focus();
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setError(''); setInfo(''); setBusy(true);
    try {
      const c = await api('/auth/otp/resend', { method: 'POST', body: { challengeId: challenge.challengeId } });
      setChallenge(c); setSentAt(Date.now()); setNow(Date.now()); setCode('');
      setInfo('A new code was sent. The previous code no longer works.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="otp">
      <h2>{challenge.purpose === 'register' ? 'Verify your email' : 'Enter your login code'}</h2>
      <p className="muted">We sent a 6-digit code to <strong>{challenge.email}</strong>. It can be used once.</p>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {info && <div className="alert alert-success" role="status">{info}</div>}
      <form onSubmit={submit} noValidate>
        <div className="field">
          <label htmlFor="otp">Verification code</label>
          <input id="otp" ref={inputRef} className="otp-input" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
            value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} aria-describedby="otp-timer" />
          <small id="otp-timer" className={expiresIn ? 'hint' : 'error'}>
            {expiresIn ? `Code expires in ${mmss(expiresIn)}` : 'This code has expired. Request a new one.'}
          </small>
        </div>
        <button className="btn btn-block" disabled={busy || code.length !== 6}>{busy ? 'Checking...' : 'Verify'}</button>
      </form>
      <div className="otp-actions">
        <button type="button" className="link-btn" onClick={resend} disabled={busy || resendIn > 0}>
          {resendIn > 0 ? `Resend code in ${resendIn}s` : 'Resend code'}
        </button>
        {onBack && <button type="button" className="link-btn" onClick={onBack}>Use a different account</button>}
      </div>
      <p className="small muted">Check your spam folder if the email does not arrive. MedConnect staff will never ask for this code.</p>
    </div>
  );
}
