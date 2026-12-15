import { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import Field from '../components/Field.jsx';
import PhoneInput from '../components/PhoneInput.jsx';
import { fromStored, toInternational } from '../utils/phoneRules.js';

const FIELDS = ['fullName', 'dateOfBirth', 'gender', 'phone', 'address', 'emergencyContactName', 'emergencyContactPhone', 'knownConditions', 'allergies'];

export default function Profile() {
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState({ type: '', text: '' });
  const [busy, setBusy] = useState(false);
  const [phone, setPhone] = useState(fromStored(''));

  useEffect(() => {
    api('/patients/me')
      .then((d) => { setForm(Object.fromEntries(FIELDS.map((k) => [k, d.profile[k] ?? '']))); setPhone(fromStored(d.profile.phone)); })
      .catch((e) => setMessage({ type: 'error', text: e.message }));
  }, []);

  if (!form) return message.text ? <div className="alert alert-error">{message.text}</div> : <p>Loading...</p>;
  const set = (e) => setForm({ ...form, [e.target.name]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setErrors({}); setMessage({ type: '', text: '' });
    try {
      await api('/patients/me', { method: 'PUT', body: { ...form, phone: toInternational(phone.national, phone.country) } });
      setMessage({ type: 'success', text: 'Profile updated.' });
    } catch (err) {
      setErrors(err.fieldErrors || {});
      setMessage({ type: 'error', text: err.message });
    } finally { setBusy(false); }
  };

  const text = (name, label, extra = {}) => (
    <Field label={label} name={name} error={errors[name]}><input id={name} name={name} value={form[name]} onChange={set} {...extra} /></Field>
  );

  return (
    <div className="card narrow">
      <h2>My profile</h2>
      {message.text && <div className={`alert alert-${message.type}`} role="alert">{message.text}</div>}
      <form onSubmit={submit} noValidate>
        {text('fullName', 'Full name')}
        <div className="grid2">
          {text('dateOfBirth', 'Date of birth', { type: 'date' })}
          <Field label="Gender" name="gender" error={errors.gender}>
            <select id="gender" name="gender" value={form.gender} onChange={set}>
              <option value="female">Female</option><option value="male">Male</option>
              <option value="other">Other</option><option value="prefer_not_to_say">Prefer not to say</option>
            </select>
          </Field>
        </div>
        <Field label="Mobile number" name="phone" error={errors.phone} hint="Saved in international format, for example +923001234567.">
          <PhoneInput id="phone" country={phone.country} national={phone.national} onChange={setPhone} invalid={Boolean(errors.phone)} />
        </Field>
        {text('address', 'Address (optional)')}
        <div className="grid2">{text('emergencyContactName', 'Emergency contact name (optional)')}{text('emergencyContactPhone', 'Emergency contact phone (optional)')}</div>
        <Field label="Known medical conditions (optional)" name="knownConditions" error={errors.knownConditions}><textarea id="knownConditions" name="knownConditions" rows="3" value={form.knownConditions} onChange={set} /></Field>
        <Field label="Allergies (optional)" name="allergies" error={errors.allergies}><textarea id="allergies" name="allergies" rows="2" value={form.allergies} onChange={set} /></Field>
        <button className="btn" disabled={busy}>{busy ? 'Saving...' : 'Save changes'}</button>
      </form>
    </div>
  );
}
