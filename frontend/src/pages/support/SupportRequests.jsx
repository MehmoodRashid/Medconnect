import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../../api/client.js';
import Field from '../../components/Field.jsx';
import { formatDateTime, slotLabel } from '../../utils/format.js';
import { CATEGORY_LABELS, STATUS_CLASS } from '../../utils/support.js';

// Patient: open a support request and see earlier ones.
export default function SupportRequests() {
  const navigate = useNavigate();
  const [requests, setRequests] = useState(null);
  const [appointments, setAppointments] = useState([]);
  const [form, setForm] = useState({ category: '', description: '', appointmentId: '' });
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api('/support/requests').then((d) => setRequests(d.requests)).catch((e) => setMessage(e.message));
    api('/appointments').then((d) => setAppointments(d.appointments)).catch(() => {});
  }, []);
  const set = (e) => { setForm({ ...form, [e.target.name]: e.target.value }); setErrors({ ...errors, [e.target.name]: undefined }); };

  const submit = async (e) => {
    e.preventDefault();
    const errs = {};
    if (!form.category) errs.category = 'Choose what you need help with.';
    if (form.description.trim().length < 10) errs.description = 'Describe the problem in at least 10 characters.';
    setErrors(errs); setMessage('');
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      const d = await api('/support/requests', { method: 'POST', body: { category: form.category, description: form.description.trim(), appointmentId: form.appointmentId ? Number(form.appointmentId) : null } });
      navigate(`/support/${d.request.id}`);
    } catch (err) {
      setErrors(err.fieldErrors || {}); setMessage(err.message);
    } finally { setBusy(false); }
  };

  return (
    <>
      <h1>Support</h1>
      <div className="card">
        <h3>Ask for help</h3>
        <p className="small muted">Our support team can help you find a doctor, sort out an appointment or fix a problem with your account. Support staff cannot see your medical records. For medical emergencies call Rescue 1122.</p>
        {message && <div className="alert alert-error" role="alert">{message}</div>}
        <form onSubmit={submit} noValidate>
          <div className="grid2">
            <Field label="What do you need help with?" name="category" error={errors.category}>
              <select id="category" name="category" value={form.category} onChange={set}>
                <option value="">Select...</option>
                {Object.entries(CATEGORY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            <Field label="Related appointment (optional)" name="appointmentId" error={errors.appointmentId}>
              <select id="appointmentId" name="appointmentId" value={form.appointmentId} onChange={set}>
                <option value="">None</option>
                {appointments.map((a) => <option key={a.id} value={a.id}>{a.doctorName} - {slotLabel(a)} ({a.status})</option>)}
              </select>
            </Field>
          </div>
          <Field label="Describe the problem" name="description" error={errors.description}>
            <textarea id="description" name="description" rows="4" maxLength={2000} value={form.description} onChange={set} />
          </Field>
          <button className="btn" disabled={busy}>{busy ? 'Sending...' : 'Send request'}</button>
        </form>
      </div>

      <div className="card">
        <h3>My requests</h3>
        {!requests && !message && <p>Loading...</p>}
        {requests && requests.length === 0 && <p className="muted">You have not asked for support yet.</p>}
        {requests && requests.length > 0 && (
          <ul className="support-list">
            {requests.map((r) => (
              <li key={r.id}>
                <Link to={`/support/${r.id}`}>
                  <span className="support-id">#{r.id}</span>
                  <span className="support-main">{CATEGORY_LABELS[r.category] || r.category}<span className="small muted"> &middot; updated {formatDateTime(r.updatedAt)}</span></span>
                  <span className={`badge ${STATUS_CLASS[r.status] || 'badge-muted'}`}>{r.status}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
