import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api/client.js';
import Field from '../../components/Field.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import VerificationNotice from '../../components/VerificationNotice.jsx';
import { formatDate, formatTime } from '../../utils/format.js';

// Add, edit and remove the doctor's own time slots. Overlaps, past times and slots with
// appointment history are refused by the backend; the page shows those messages.
const LENGTHS = [['', 'One slot (start to end)'], ['15', 'Split into 15-minute slots'], ['20', 'Split into 20-minute slots'], ['30', 'Split into 30-minute slots'], ['45', 'Split into 45-minute slots'], ['60', 'Split into 60-minute slots']];
const emptyForm = { date: '', startTime: '', endTime: '', slotMinutes: '30' };

export default function DoctorAvailability() {
  const [profile, setProfile] = useState(null);
  const [range, setRange] = useState(30);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [form, setForm] = useState(emptyForm);
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState({ type: '', text: '' });
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(null); // { id, date, startTime, endTime }

  const load = () => {
    setError('');
    api(`/doctor/availability?days=${range}`).then(setData).catch((e) => setError(e.message));
  };
  useEffect(load, [range]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { api('/doctor/profile').then((d) => setProfile(d.profile)).catch(() => {}); }, []);

  const set = (e) => setForm({ ...form, [e.target.name]: e.target.value });
  const add = async (e) => {
    e.preventDefault();
    setBusy(true); setErrors({}); setMessage({ type: '', text: '' });
    try {
      const d = await api('/doctor/availability', { method: 'POST', body: { ...form, slotMinutes: form.slotMinutes || undefined } });
      setMessage({ type: 'success', text: `${d.created} time slot${d.created === 1 ? '' : 's'} added.${d.visibleToPatients ? '' : ' They will be visible to patients after your account is verified.'}` });
      setForm({ ...emptyForm, date: form.date, slotMinutes: form.slotMinutes });
      load();
    } catch (err) {
      setErrors(err.fieldErrors || {});
      setMessage({ type: 'error', text: err.message });
    } finally { setBusy(false); }
  };

  const saveEdit = async () => {
    setBusy(true); setMessage({ type: '', text: '' });
    try {
      await api(`/doctor/availability/${editing.id}`, { method: 'PUT', body: { date: editing.date, startTime: editing.startTime, endTime: editing.endTime } });
      setEditing(null); setMessage({ type: 'success', text: 'Time slot updated.' }); load();
    } catch (err) {
      setMessage({ type: 'error', text: err.fieldErrors && Object.values(err.fieldErrors)[0] ? `${err.message} ${Object.values(err.fieldErrors)[0]}` : err.message });
    } finally { setBusy(false); }
  };

  const remove = async (slot) => {
    setBusy(true); setMessage({ type: '', text: '' });
    try {
      await api(`/doctor/availability/${slot.id}`, { method: 'DELETE' });
      setMessage({ type: 'success', text: 'Time slot removed.' }); load();
    } catch (err) { setMessage({ type: 'error', text: err.message }); } finally { setBusy(false); }
  };

  const byDate = {};
  for (const s of (data && data.slots) || []) (byDate[s.slotDate] ||= []).push(s);
  const canPublish = !profile || profile.permissions.canPublishSlots;

  return (
    <>
      <h1>Availability</h1>
      {profile && <VerificationNotice status={profile.verificationStatus} />}
      {message.text && <div className={`alert alert-${message.type}`} role="alert">{message.text}</div>}

      <div className="card">
        <h3>Add time slots</h3>
        {!canPublish ? <p className="muted">Your account cannot publish time slots.</p> : (
          <form onSubmit={add} noValidate className="slot-form">
            <Field label="Date" name="date" error={errors.date}><input id="date" name="date" type="date" value={form.date} min={data ? data.from : undefined} onChange={set} /></Field>
            <Field label="From" name="startTime" error={errors.startTime}><input id="startTime" name="startTime" type="time" value={form.startTime} onChange={set} /></Field>
            <Field label="To" name="endTime" error={errors.endTime}><input id="endTime" name="endTime" type="time" value={form.endTime} onChange={set} /></Field>
            <Field label="Slots" name="slotMinutes" error={errors.slotMinutes}>
              <select id="slotMinutes" name="slotMinutes" value={form.slotMinutes} onChange={set}>
                {LENGTHS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </Field>
            <div className="slot-form-submit"><button className="btn" disabled={busy}>{busy ? 'Saving...' : 'Add'}</button></div>
          </form>
        )}
      </div>

      <div className="card">
        <div className="card-head">
          <h3>Your schedule</h3>
          <label className="inline-select">Show next{' '}
            <select value={range} onChange={(e) => setRange(Number(e.target.value))}>
              {[7, 30, 60, 90, 180].map((n) => <option key={n} value={n}>{n} days</option>)}
            </select>
          </label>
        </div>
        {error && <div className="alert alert-error" role="alert">{error} <button className="link-btn" onClick={load}>Try again</button></div>}
        {!data && !error && <p>Loading...</p>}
        {data && data.slots.length === 0 && <p className="muted">No time slots in this period. Add some above so patients can request appointments.</p>}
        {Object.entries(byDate).map(([date, slots]) => (
          <div key={date} className="slot-day">
            <h4>{formatDate(date)}</h4>
            <ul className="slot-list">
              {slots.map((s) => (
                <li key={s.id}>
                  {editing && editing.id === s.id ? (
                    <div className="slot-edit">
                      <input type="date" aria-label="Date" value={editing.date} onChange={(e) => setEditing({ ...editing, date: e.target.value })} />
                      <input type="time" aria-label="Start" value={editing.startTime} onChange={(e) => setEditing({ ...editing, startTime: e.target.value })} />
                      <input type="time" aria-label="End" value={editing.endTime} onChange={(e) => setEditing({ ...editing, endTime: e.target.value })} />
                      <button className="btn btn-sm" disabled={busy} onClick={saveEdit}>Save</button>
                      <button className="btn btn-outline btn-sm" onClick={() => setEditing(null)}>Cancel</button>
                    </div>
                  ) : (
                    <>
                      <span className="slot-time">{formatTime(s.startTime)}-{formatTime(s.endTime)}</span>
                      <StatusBadge value={s.state} />
                      {s.appointmentId && <Link to={`/doctor/appointments/${s.appointmentId}`}>{s.patientName}</Link>}
                      {!s.editable && s.state === 'free' && (
                        <span className="small muted slot-actions" title="This slot was used by an earlier appointment, so its time stays fixed for the history. Patients can still book it.">Bookable &middot; time locked (has history)</span>
                      )}
                      {s.editable && canPublish && (
                        <span className="slot-actions">
                          <button className="link-btn small" onClick={() => setEditing({ id: s.id, date: s.slotDate, startTime: formatTime(s.startTime), endTime: formatTime(s.endTime) })}>Edit</button>
                          <button className="link-btn small" disabled={busy} onClick={() => remove(s)}>Remove</button>
                        </span>
                      )}
                    </>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </>
  );
}
