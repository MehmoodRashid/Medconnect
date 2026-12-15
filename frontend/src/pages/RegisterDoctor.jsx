import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/client.js';
import { useAuth, homePath } from '../context/AuthContext.jsx';
import Field from '../components/Field.jsx';
import PasswordInput from '../components/PasswordInput.jsx';
import PasswordRequirements from '../components/PasswordRequirements.jsx';
import PhoneInput from '../components/PhoneInput.jsx';
import { checkPassword } from '../utils/passwordRules.js';
import { DEFAULT_COUNTRY, toInternational, validateNational } from '../utils/phoneRules.js';
import { validateName } from '../utils/nameRules.js';
import OtpVerification from '../components/OtpVerification.jsx';

// Doctor self-registration. New doctors start as "unverified" until an administrator checks their licence.
const empty = { fullName: '', email: '', password: '', confirmPassword: '', specialtyId: '', qualifications: '', licenseNumber: '', experienceYears: '', phoneCountry: DEFAULT_COUNTRY, phoneNational: '' };

export default function RegisterDoctor() {
  const { registerDoctor } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState(empty);
  const [specialties, setSpecialties] = useState(null);
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [challenge, setChallenge] = useState(null);

  useEffect(() => { api('/specialties').then((d) => setSpecialties(d.specialties)).catch((e) => setMessage(e.message)); }, []);
  // Editing a field clears its old error, so live messages (e.g. "Passwords do not match.") show correctly.
  const clearError = (key) => setErrors((prev) => (prev[key] ? { ...prev, [key]: undefined } : prev));
  const set = (e) => { setForm({ ...form, [e.target.name]: e.target.value }); clearError(e.target.name); };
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
    if (!form.specialtyId) clientErrors.specialtyId = 'Select your specialty.';
    if (!form.qualifications.trim()) clientErrors.qualifications = 'Enter your qualifications.';
    if (!form.licenseNumber.trim()) clientErrors.licenseNumber = 'Enter your medical licence / registration number.';
    if (!checkPassword(form.password).allMet) clientErrors.password = 'Your password does not meet all the requirements below.';
    if (!form.confirmPassword) clientErrors.confirmPassword = 'Please confirm your password.';
    else if (form.confirmPassword !== form.password) clientErrors.confirmPassword = 'Passwords do not match.';
    const phoneErr = validateNational(form.phoneNational, form.phoneCountry);
    if (phoneErr) clientErrors.phone = phoneErr;
    if (Object.keys(clientErrors).length) return setErrors(clientErrors);
    setErrors({}); setBusy(true);
    try {
      const { confirmPassword, phoneCountry, phoneNational, ...payload } = form;
      const c = await registerDoctor({ ...payload, phone: toInternational(phoneNational, phoneCountry), specialtyId: Number(payload.specialtyId) || null, experienceYears: payload.experienceYears === '' ? null : payload.experienceYears });
      setChallenge(c); // the account exists; the emailed code verifies the email and starts the session
    } catch (err) {
      setErrors(err.fieldErrors || {});
      setMessage(err.message);
    } finally { setBusy(false); }
  };

  const input = (name, label, props = {}) => (
    <Field label={label} name={name} error={errors[name]} hint={props.hint}>
      <input id={name} name={name} value={form[name]} onChange={set} type={props.type} autoComplete={props.autoComplete} />
    </Field>
  );

  if (challenge) {
    return <div className="card narrow"><OtpVerification challenge={challenge} onVerified={(user) => navigate(homePath(user.role))} /></div>;
  }

  return (
    <div className="card narrow">
      <h2>Register as a doctor</h2>
      <p className="muted">Your account will be <strong>awaiting verification</strong> until an administrator checks your licence. Patients cannot see you or book with you before that.</p>
      {message && <div className="alert alert-error" role="alert">{message}</div>}
      <form onSubmit={submit} noValidate>
        {input('fullName', 'Full name', { autoComplete: 'name' })}
        {input('email', 'Email', { type: 'email', autoComplete: 'email' })}
        <Field label="Password" name="password" error={errors.password}>
          <PasswordInput id="password" value={form.password} onChange={set} autoComplete="new-password" invalid={Boolean(errors.password)} describedBy="password-help" strong={checkPassword(form.password).allMet} />
          <PasswordRequirements id="password-help" value={form.password} />
        </Field>
        <Field label="Confirm password" name="confirmPassword" error={errors.confirmPassword || (mismatch ? 'Passwords do not match.' : undefined)}>
          <PasswordInput id="confirmPassword" value={form.confirmPassword} onChange={set} autoComplete="new-password" invalid={Boolean(errors.confirmPassword) || mismatch} strong={!mismatch && form.confirmPassword !== '' && checkPassword(form.password).allMet} />
        </Field>
        <Field label="Specialty" name="specialtyId" error={errors.specialtyId}>
          <select id="specialtyId" name="specialtyId" value={form.specialtyId} onChange={set}>
            <option value="">{specialties ? 'Select...' : 'Loading...'}</option>
            {(specialties || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
        {input('qualifications', 'Qualifications', { hint: 'e.g. MBBS, FCPS' })}
        {input('licenseNumber', 'Medical licence / registration number')}
        {input('experienceYears', 'Years of experience (optional)', { type: 'number' })}
        <Field label="Mobile number" name="phone" error={errors.phone} hint="Choose your country code, then enter the number using digits only.">
          <PhoneInput id="phone" country={form.phoneCountry} national={form.phoneNational} invalid={Boolean(errors.phone)}
            onChange={({ country, national }) => { setForm({ ...form, phoneCountry: country, phoneNational: national }); clearError('phone'); }} />
        </Field>
        <button className="btn btn-block" disabled={busy}>{busy ? 'Creating account...' : 'Register'}</button>
      </form>
      <p className="muted">Already registered? <Link to="/login">Log in</Link> &middot; Patient? <Link to="/register">Create a patient account</Link></p>
    </div>
  );
}
