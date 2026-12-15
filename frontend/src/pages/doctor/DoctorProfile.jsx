import { useEffect, useState } from 'react';
import { api } from '../../api/client.js';
import Field from '../../components/Field.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import VerificationNotice from '../../components/VerificationNotice.jsx';
import PhoneInput from '../../components/PhoneInput.jsx';
import { fromStored, toInternational } from '../../utils/phoneRules.js';

// Doctor profile. Verification status is read-only; specialty and licence are locked once an
// administrator has verified them (the backend enforces both rules).
const FIELDS = ['fullName', 'phone', 'specialtyId', 'qualifications', 'licenseNumber', 'experienceYears', 'bio'];

export default function DoctorProfile() {
  const [profile, setProfile] = useState(null);
  const [form, setForm] = useState(null);
  const [specialties, setSpecialties] = useState([]);
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState({ type: '', text: '' });
  const [busy, setBusy] = useState(false);
  const [phone, setPhone] = useState(fromStored(''));

  const fill = (p) => { setProfile(p); setForm(Object.fromEntries(FIELDS.map((k) => [k, p[k] ?? '']))); setPhone(fromStored(p.phone)); };
  useEffect(() => {
    api('/doctor/profile').then((d) => fill(d.profile)).catch((e) => setMessage({ type: 'error', text: e.message }));
    api('/specialties').then((d) => setSpecialties(d.specialties)).catch(() => {});
  }, []);

  if (!form) return message.text ? <div className="alert alert-error">{message.text}</div> : <p className="center-note">Loading...</p>;
  const set = (e) => setForm({ ...form, [e.target.name]: e.target.value });
  const locked = !profile.permissions.canEditSpecialtyAndLicense;

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setErrors({}); setMessage({ type: '', text: '' });
    try {
      const body = { ...form, phone: toInternational(phone.national, phone.country) || null, specialtyId: Number(form.specialtyId), experienceYears: form.experienceYears === '' ? null : form.experienceYears };
      const d = await api('/doctor/profile', { method: 'PUT', body });
      fill(d.profile);
      setMessage({ type: 'success', text: 'Profile updated.' });
    } catch (err) {
      setErrors(err.fieldErrors || {});
      setMessage({ type: 'error', text: err.message });
    } finally { setBusy(false); }
  };

  const text = (name, label, extra = {}) => (
    <Field label={label} name={name} error={errors[name]} hint={extra.hint}>
      <input id={name} name={name} value={form[name]} onChange={set} disabled={extra.disabled} type={extra.type} min={extra.min} max={extra.max} />
    </Field>
  );

  return (
    <div className="card narrow">
      <h2>My profile</h2>
      <VerificationNotice status={profile.verificationStatus} />
      {message.text && <div className={`alert alert-${message.type}`} role="alert">{message.text}</div>}
      <dl className="details">
        <dt>Email (login)</dt><dd>{profile.email}</dd>
        <dt>Verification</dt><dd><StatusBadge value={profile.verificationStatus} /> <span className="small muted">Set by an administrator</span></dd>
        <dt>Consultations</dt><dd>Virtual (video link: not configured yet)</dd>
      </dl>
      <form onSubmit={submit} noValidate>
        {text('fullName', 'Display name')}
        <Field label="Mobile number (not shown to patients)" name="phone" error={errors.phone}>
          <PhoneInput id="phone" country={phone.country} national={phone.national} onChange={setPhone} invalid={Boolean(errors.phone)} />
        </Field>
        <Field label="Specialty" name="specialtyId" error={errors.specialtyId} hint={locked ? 'Verified - contact an administrator to change it.' : undefined}>
          <select id="specialtyId" name="specialtyId" value={form.specialtyId} onChange={set} disabled={locked}>
            {specialties.length === 0 && <option value={form.specialtyId}>{profile.specialtyName}</option>}
            {specialties.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
        {text('licenseNumber', 'Medical licence / registration number', { disabled: locked, hint: locked ? 'Verified - contact an administrator to change it.' : 'Checked by an administrator before you are verified.' })}
        <Field label="Qualifications" name="qualifications" error={errors.qualifications}><input id="qualifications" name="qualifications" value={form.qualifications} onChange={set} /></Field>
        {text('experienceYears', 'Years of experience (optional)', { type: 'number', min: 0, max: 70 })}
        <Field label="About you (optional)" name="bio" error={errors.bio}><textarea id="bio" name="bio" rows="3" maxLength={2000} value={form.bio} onChange={set} /></Field>
        <button className="btn" disabled={busy}>{busy ? 'Saving...' : 'Save changes'}</button>
      </form>
    </div>
  );
}
