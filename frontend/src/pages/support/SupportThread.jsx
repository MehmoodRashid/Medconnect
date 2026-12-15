import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../../api/client.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { formatDateTime } from '../../utils/format.js';
import { CATEGORY_LABELS, STATUS_CLASS } from '../../utils/support.js';

// One support request with its messages. Used by patients (/support/:id), support agents
// (/agent/requests/:id) and admins (/admin/support/:id); staff also get the action panel.
export default function SupportThread() {
  const { id } = useParams();
  const { user } = useAuth();
  const staff = user.role === 'support_agent' || user.role === 'admin';
  const backTo = user.role === 'patient' ? '/support' : user.role === 'admin' ? '/admin/support' : '/agent';
  const [req, setReq] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [doctors, setDoctors] = useState([]);
  const [agents, setAgents] = useState([]);
  const [escalation, setEscalation] = useState({ doctorId: '', note: '' });
  const [agentId, setAgentId] = useState('');

  const load = () => api(`/support/requests/${id}`).then((d) => setReq(d.request)).catch((e) => setError(e.message));
  useEffect(() => { load(); }, [id]);
  useEffect(() => {
    if (!staff) return;
    api('/support/doctors').then((d) => setDoctors(d.doctors)).catch(() => {});
    if (user.role === 'admin') api('/support/agents').then((d) => setAgents(d.agents)).catch(() => {});
  }, [staff, user.role]);

  const act = async (path, body, done) => {
    setBusy(true); setNotice(''); setError('');
    try {
      const d = await api(`/support/requests/${id}${path}`, { method: 'POST', body });
      setReq(d.request);
      if (done) done();
    } catch (e) {
      setNotice(Object.values(e.fieldErrors || {})[0] || e.message);
    } finally { setBusy(false); }
  };

  if (error && !req) return <div className="card narrow"><div className="alert alert-error" role="alert">{error}</div><Link to={backTo}>Back</Link></div>;
  if (!req) return <p className="center-note">Loading...</p>;
  const closed = req.status === 'Closed';

  return (
    <>
      <p className="small"><Link to={backTo}>&larr; Back to {user.role === 'patient' ? 'my requests' : 'the queue'}</Link></p>
      <div className="card">
        <div className="card-head">
          <h2>Request #{req.id}: {CATEGORY_LABELS[req.category] || req.category}</h2>
          <span className={`badge ${STATUS_CLASS[req.status] || 'badge-muted'}`}>{req.status}</span>
        </div>
        <dl className="details details-compact">
          {staff && (<><dt>Patient</dt><dd>{req.patientName}{req.patientEmail && <span className="muted"> ({req.patientEmail})</span>}</dd></>)}
          <dt>Opened</dt><dd>{formatDateTime(req.createdAt)}</dd>
          <dt>Handled by</dt><dd>{req.assignedAgentName || 'Not assigned yet'}</dd>
          {req.escalatedDoctorName && (<><dt>Doctor</dt><dd>{req.escalatedDoctorName}</dd></>)}
          {req.appointmentId && (<><dt>Appointment</dt><dd>#{req.appointmentId}</dd></>)}
        </dl>
        <p className="prewrap">{req.description}</p>
        {staff && <p className="small muted">Support staff see contact details only - no medical records, assessments or appointment notes.</p>}
      </div>

      {staff && !closed && (
        <div className="card support-actions">
          <h3>Actions</h3>
          {notice && <div className="alert alert-error" role="alert">{notice}</div>}
          <div className="actions">
            {user.role === 'support_agent' && req.assignedAgentId !== user.id && req.isOpen && (
              <button className="btn btn-sm" disabled={busy} onClick={() => act('/assign', {})}>Assign to me</button>
            )}
            {req.status !== 'Resolved' && <button className="btn btn-outline btn-sm" disabled={busy} onClick={() => act('/status', { status: 'Resolved' })}>Mark resolved</button>}
            <button className="btn btn-outline btn-sm" disabled={busy} onClick={() => act('/status', { status: 'Closed' })}>Close</button>
          </div>
          {user.role === 'admin' && req.isOpen && (
            <div className="inline-form">
              <label htmlFor="assign-agent">Assign to agent</label>
              <select id="assign-agent" value={agentId} onChange={(e) => setAgentId(e.target.value)}>
                <option value="">Select...</option>
                {agents.map((a) => <option key={a.id} value={a.id}>{a.name || a.email}</option>)}
              </select>
              <button className="btn btn-sm" disabled={busy || !agentId} onClick={() => act('/assign', { agentId: Number(agentId) }, () => setAgentId(''))}>Assign</button>
            </div>
          )}
          {req.isOpen && (
            <div className="inline-form">
              <label htmlFor="esc-doctor">Connect with a doctor</label>
              <select id="esc-doctor" value={escalation.doctorId} onChange={(e) => setEscalation({ ...escalation, doctorId: e.target.value })}>
                <option value="">Select...</option>
                {doctors.map((d) => <option key={d.id} value={d.id}>{d.fullName} - {d.specialtyName}{d.verificationStatus === 'demo' ? ' (DEMO)' : ''}</option>)}
              </select>
              <input aria-label="Note for the doctor (optional)" placeholder="Note for the doctor (optional)" maxLength={300} value={escalation.note} onChange={(e) => setEscalation({ ...escalation, note: e.target.value })} />
              <button className="btn btn-sm" disabled={busy || !escalation.doctorId}
                onClick={() => act('/escalate', { doctorId: Number(escalation.doctorId), note: escalation.note.trim() || null }, () => setEscalation({ doctorId: '', note: '' }))}>Escalate</button>
            </div>
          )}
        </div>
      )}

      <div className="card">
        <h3>Messages</h3>
        {req.messages.length === 0 && <p className="muted">No messages yet.</p>}
        <ul className="thread">
          {req.messages.map((m) => (
            <li key={m.id} className={m.isSystemNote ? 'thread-note' : m.mine ? 'thread-mine' : 'thread-other'}>
              <div className="small muted">{m.isSystemNote ? 'Update' : m.mine ? 'You' : `${m.senderName || 'MedConnect support'}${m.senderRole === 'patient' ? ' (patient)' : m.senderRole === 'doctor' ? ' (doctor)' : ' (support)'}`} &middot; {formatDateTime(m.sentAt)}</div>
              <div className="prewrap">{m.message}</div>
            </li>
          ))}
        </ul>
        {closed ? <p className="muted small">This request is closed.{user.role === 'patient' && <> Need more help? <Link to="/support">Open a new request</Link>.</>}</p> : (
          <form onSubmit={(e) => { e.preventDefault(); if (reply.trim()) act('/messages', { message: reply.trim() }, () => setReply('')); }}>
            <label htmlFor="reply" className="visually-hidden">Reply</label>
            <textarea id="reply" rows="3" maxLength={2000} placeholder="Write a reply..." value={reply} onChange={(e) => setReply(e.target.value)} />
            {!staff && notice && <div className="alert alert-error" role="alert">{notice}</div>}
            <div className="actions"><button className="btn btn-sm" disabled={busy || !reply.trim()}>{busy ? 'Sending...' : 'Send reply'}</button></div>
          </form>
        )}
      </div>
    </>
  );
}
