import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth, homePath } from '../context/AuthContext.jsx';
import Field from '../components/Field.jsx';
import PasswordInput from '../components/PasswordInput.jsx';
import PasswordRequirements from '../components/PasswordRequirements.jsx';
import PhoneInput from '../components/PhoneInput.jsx';
import { checkPassword } from '../utils/passwordRules.js';
import { DEFAULT_COUNTRY, toInternational, validateNational } from '../utils/phoneRules.js';
import { validateName } from '../utils/nameRules.js';
import OtpVerification from '../components/OtpVerification.jsx';

const empty = { fullName: '', email: '', password: '', confirmPassword: '', dateOfBirth: '', gender: '', phoneCountry: DEFAULT_COUNTRY, phoneNational: '' };

export default function Register() {
  const { registerPatient } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState(empty);
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [challenge, setChallenge] = useState(null);

  // Editing a field clears its old error, so live messages (e.g. "Passwords do not match.") show correctly.
  const clearError = (key) => setErrors((prev) => (prev[key] ? { ...prev, [key]: undefined } : prev));
  const set = (e) => { setForm({ ...form, [e.target.name]: e.target.value }); clearError(e.target.name); };
  // Shown as soon as the confirmation is typed, not only on submit.
  const mismatch = form.confirmPassword !== '' && form.confirmPassword !== form.password;

  const submit = async (e) => {
    e.preventDefault();
    setMessage('');
    // Required fields are checked here too, so every missing field is shown at once
    // (the backend still validates everything).
    const clientErrors = {};
    const nameErr = validateName(form.fullName);
    if (nameErr) clientErrors.fullName = nameErr;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.email.trim())) clientErrors.email = 'Enter a valid email address.';
    if (!form.dateOfBirth) clientErrors.dateOfBirth = 'Enter your date of birth.';
    if (!form.gender) clientErrors.gender = 'Select a gender option.';
    if (!checkPassword(form.password).allMet) clientErrors.password = 'Your password does not meet all the requirements below.';
    if (!form.confirmPassword) clientErrors.confirmPassword = 'Please confirm your password.';
    else if (form.confirmPassword !== form.password) clientErrors.confirmPassword = 'Passwords do not match.';
    const phoneErr = validateNational(form.phoneNational, form.phoneCountry);
    if (phoneErr) clientErrors.phone = phoneErr;
    if (Object.keys(clientErrors).length) {
      setErrors(clientErrors);
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const { confirmPassword, phoneCountry, phoneNational, ...rest } = form;
      const c = await registerPatient({ ...rest, phone: toInternational(phoneNational, phoneCountry) });
      setChallenge(c); // the account exists; the emailed code verifies the email and starts the session
    } catch (err) {
      setErrors(err.fieldErrors || {});
      setMessage(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (challenge) {
    return <div className="card narrow"><OtpVerification challenge={challenge} onVerified={(user) => navigate(homePath(user.role))} /></div>;
  }

  return (
    <div className="card narrow">
      <h2>Create your patient account</h2>
      {message && <div className="alert alert-error" role="alert">{message}</div>}
      <form onSubmit={submit} noValidate>
        <Field label="Full name" name="fullName" error={errors.fullName}><input id="fullName" name="fullName" value={form.fullName} onChange={set} autoComplete="name" /></Field>
        <Field label="Email" name="email" error={errors.email}><input id="email" name="email" type="email" value={form.email} onChange={set} autoComplete="email" /></Field>
        <div className="grid2">
          <Field label="Date of birth" name="dateOfBirth" error={errors.dateOfBirth}><input id="dateOfBirth" name="dateOfBirth" type="date" value={form.dateOfBirth} onChange={set} /></Field>
          <Field label="Gender" name="gender" error={errors.gender}>
            <select id="gender" name="gender" value={form.gender} onChange={set}>
              <option value="">Select...</option><option value="female">Female</option><option value="male">Male</option>
              <option value="other">Other</option><option value="prefer_not_to_say">Prefer not to say</option>
            </select>
          </Field>
        </div>
        <Field label="Mobile number" name="phone" error={errors.phone} hint="Choose your country code, then enter the number using digits only.">
          <PhoneInput id="phone" country={form.phoneCountry} national={form.phoneNational} invalid={Boolean(errors.phone)}
            onChange={({ country, national }) => { setForm({ ...form, phoneCountry: country, phoneNational: national }); clearError('phone'); }} />
        </Field>
        <Field label="Password" name="password" error={errors.password}>
          <PasswordInput id="password" value={form.password} onChange={set} autoComplete="new-password" invalid={Boolean(errors.password)} describedBy="password-help" strong={checkPassword(form.password).allMet} />
          <PasswordRequirements id="password-help" value={form.password} />
        </Field>
        <Field label="Confirm password" name="confirmPassword" error={errors.confirmPassword || (mismatch ? 'Passwords do not match.' : undefined)}>
          <PasswordInput id="confirmPassword" value={form.confirmPassword} onChange={set} autoComplete="new-password" invalid={Boolean(errors.confirmPassword) || mismatch} strong={!mismatch && form.confirmPassword !== '' && checkPassword(form.password).allMet} />
        </Field>
        <button className="btn btn-block" disabled={busy}>{busy ? 'Creating account...' : 'Register'}</button>
      </form>
      <p className="muted">Already registered? <Link to="/login">Log in</Link> &middot; Doctor? <Link to="/register/doctor">Register as a doctor</Link></p>
    </div>
  );
}
