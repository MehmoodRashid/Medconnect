// Patient support requests (support_requests + support_messages, existing tables).
// Patients see only their own requests. Support agents and admins see the queue, but only the
// patient's name and email - never medical records, assessments or appointment notes.
const notifications = require('./notificationService');
const { HttpError, withTransaction } = require('./doctorService');

const CATEGORIES = ['find_doctor', 'appointment', 'technical', 'general'];
const STATUSES = ['New', 'Assigned', 'In Progress', 'Escalated', 'Resolved', 'Closed'];
const OPEN = ['New', 'Assigned', 'In Progress', 'Escalated'];

const LIST_SQL = `
  SELECT r.id, r.category, r.status, r.description, r.created_at AS createdAt, r.updated_at AS updatedAt,
         r.appointment_id AS appointmentId, r.patient_id AS patientId, p.full_name AS patientName,
         r.assigned_agent_id AS assignedAgentId, au.display_name AS assignedAgentName,
         r.escalated_doctor_id AS escalatedDoctorId, d.full_name AS escalatedDoctorName,
         (SELECT COUNT(*) FROM support_messages m WHERE m.request_id = r.id) AS messageCount
    FROM support_requests r
    JOIN patient_profiles p ON p.user_id = r.patient_id
    LEFT JOIN users au ON au.id = r.assigned_agent_id
    LEFT JOIN doctor_profiles d ON d.user_id = r.escalated_doctor_id`;

const shape = (r) => ({ ...r, messageCount: Number(r.messageCount) || 0, isOpen: OPEN.includes(r.status) });

async function create(db, patientId, { category, description, appointmentId }) {
  return withTransaction(db, async (conn) => {
    if (appointmentId) {
      const [own] = await conn.query('SELECT id FROM appointments WHERE id = ? AND patient_id = ?', [appointmentId, patientId]);
      if (!own.length) throw new HttpError(400, 'Please fix the highlighted fields.', { appointmentId: 'Appointment not found.' });
    }
    const [ins] = await conn.query(
      'INSERT INTO support_requests (patient_id, category, appointment_id, description) VALUES (?, ?, ?, ?)',
      [patientId, category, appointmentId || null, description]
    );
    // Tell the support team (all active agents) that something new arrived.
    const [agents] = await conn.query("SELECT id FROM users WHERE role = 'support_agent' AND is_active = 1");
    for (const a of agents) {
      await notifications.notify(conn, a.id, 'support_new', `New support request #${ins.insertId} (${category.replace('_', ' ')}).`, `/agent/requests/${ins.insertId}`);
    }
    return ins.insertId;
  });
}

async function listForPatient(db, patientId) {
  const [rows] = await db.query(`${LIST_SQL} WHERE r.patient_id = ? ORDER BY r.updated_at DESC, r.id DESC LIMIT 100`, [patientId]);
  return rows.map(({ patientId: _p, ...r }) => shape(r));
}

const VIEWS = {
  open: "r.status IN ('New','Assigned','In Progress','Escalated')",
  new: "r.status = 'New'",
  mine: 'r.assigned_agent_id = ? AND r.status IN (\'Assigned\',\'In Progress\',\'Escalated\')',
  escalated: "r.status = 'Escalated'",
  closed: "r.status IN ('Resolved','Closed')",
  all: '1 = 1',
};

async function listForStaff(db, staffId, view) {
  const where = VIEWS[view] || VIEWS.open; // fixed list, never user text
  const params = view === 'mine' ? [staffId] : [];
  const [rows] = await db.query(`${LIST_SQL} WHERE ${where} ORDER BY r.status = 'New' DESC, r.updated_at DESC LIMIT 200`, params);
  return rows.map(shape);
}

// One request with its messages. scope: { role, userId }. Patients only reach their own.
async function get(db, id, scope) {
  const ownOnly = scope.role === 'patient';
  const [rows] = await db.query(`${LIST_SQL} WHERE r.id = ?${ownOnly ? ' AND r.patient_id = ?' : ''}`, ownOnly ? [id, scope.userId] : [id]);
  if (!rows[0]) return null;
  const r = shape(rows[0]);
  const [msgs] = await db.query(
    `SELECT m.id, m.message, m.is_system_note AS isSystemNote, m.sent_at AS sentAt, u.role AS senderRole,
            COALESCE(p.full_name, d.full_name, u.display_name) AS senderName, (m.sender_id = ?) AS mine
       FROM support_messages m
       JOIN users u ON u.id = m.sender_id
       LEFT JOIN patient_profiles p ON p.user_id = u.id
       LEFT JOIN doctor_profiles d ON d.user_id = u.id
      WHERE m.request_id = ? ORDER BY m.sent_at, m.id`,
    [scope.userId, id]
  );
  const request = { ...r, messages: msgs.map((m) => ({ ...m, isSystemNote: Boolean(Number(m.isSystemNote)), mine: Boolean(Number(m.mine)) })) };
  if (ownOnly) delete request.patientId;
  else {
    // Contact details for the support team: email only (no medical data).
    const [[u]] = await db.query('SELECT email FROM users WHERE id = ?', [r.patientId]);
    request.patientEmail = u ? u.email : null;
  }
  return request;
}

async function addMessage(db, id, scope, message) {
  return withTransaction(db, async (conn) => {
    const ownOnly = scope.role === 'patient';
    const [rows] = await conn.query(
      `SELECT id, patient_id AS patientId, assigned_agent_id AS agentId, status FROM support_requests WHERE id = ?${ownOnly ? ' AND patient_id = ?' : ''} FOR UPDATE`,
      ownOnly ? [id, scope.userId] : [id]
    );
    const r = rows[0];
    if (!r) throw new HttpError(404, 'Support request not found.');
    if (r.status === 'Closed') throw new HttpError(409, 'This request is closed. Please open a new request.');
    await conn.query('INSERT INTO support_messages (request_id, sender_id, message) VALUES (?, ?, ?)', [id, scope.userId, message]);
    if (ownOnly) {
      // Patient replied: a resolved request is reopened; the assigned agent is told.
      if (r.status === 'Resolved') await conn.query("UPDATE support_requests SET status = 'In Progress' WHERE id = ?", [id]);
      else await conn.query('UPDATE support_requests SET updated_at = CURRENT_TIMESTAMP WHERE id = ?', [id]);
      if (r.agentId) await notifications.notify(conn, r.agentId, 'support_reply', `The patient replied to support request #${id}.`, `/agent/requests/${id}`);
    } else {
      if (r.status === 'New' || r.status === 'Assigned') {
        await conn.query("UPDATE support_requests SET status = 'In Progress', assigned_agent_id = COALESCE(assigned_agent_id, ?) WHERE id = ?", [scope.role === 'support_agent' ? scope.userId : null, id]);
      } else await conn.query('UPDATE support_requests SET updated_at = CURRENT_TIMESTAMP WHERE id = ?', [id]);
      await notifications.notify(conn, r.patientId, 'support_reply', `MedConnect support replied to your request #${id}.`, `/support/${id}`);
    }
  });
}

const systemNote = (conn, id, userId, text) =>
  conn.query('INSERT INTO support_messages (request_id, sender_id, message, is_system_note) VALUES (?, ?, ?, 1)', [id, userId, text]);

async function lockRequest(conn, id) {
  const [rows] = await conn.query('SELECT id, patient_id AS patientId, status, assigned_agent_id AS agentId FROM support_requests WHERE id = ? FOR UPDATE', [id]);
  if (!rows[0]) throw new HttpError(404, 'Support request not found.');
  return rows[0];
}

// Agent takes the request, or an admin assigns it to an agent.
async function assign(db, id, actor, agentId) {
  return withTransaction(db, async (conn) => {
    const r = await lockRequest(conn, id);
    if (!OPEN.includes(r.status)) throw new HttpError(409, `This request is ${r.status.toLowerCase()}.`);
    const [[agent]] = await conn.query("SELECT id, display_name AS name FROM users WHERE id = ? AND role = 'support_agent' AND is_active = 1", [agentId]);
    if (!agent) throw new HttpError(400, 'Please fix the highlighted fields.', { agentId: 'Choose an active support agent.' });
    await conn.query("UPDATE support_requests SET assigned_agent_id = ?, status = IF(status = 'New', 'Assigned', status) WHERE id = ?", [agent.id, id]);
    await systemNote(conn, id, actor.userId, `Assigned to ${agent.name || 'a support agent'}.`);
    if (agent.id !== actor.userId) await notifications.notify(conn, agent.id, 'support_assigned', `Support request #${id} was assigned to you.`, `/agent/requests/${id}`);
  });
}

async function setStatus(db, id, actor, status) {
  return withTransaction(db, async (conn) => {
    const r = await lockRequest(conn, id);
    if (r.status === status) return;
    if (r.status === 'Closed') throw new HttpError(409, 'Closed requests cannot be changed.');
    await conn.query('UPDATE support_requests SET status = ? WHERE id = ?', [status, id]);
    await systemNote(conn, id, actor.userId, `Status changed from ${r.status} to ${status}.`);
    if (status === 'Resolved' || status === 'Closed') {
      await notifications.notify(conn, r.patientId, 'support_status', `Your support request #${id} was marked ${status.toLowerCase()}.`, `/support/${id}`);
    }
  });
}

// Connect the patient with a doctor: the doctor is notified with the request summary only.
async function escalate(db, id, actor, doctorId, note) {
  return withTransaction(db, async (conn) => {
    const r = await lockRequest(conn, id);
    if (!OPEN.includes(r.status)) throw new HttpError(409, `This request is ${r.status.toLowerCase()}.`);
    const [[doc]] = await conn.query(
      `SELECT d.user_id AS id, d.full_name AS name FROM doctor_profiles d JOIN users u ON u.id = d.user_id
        WHERE d.user_id = ? AND u.is_active = 1 AND d.verification_status IN ('verified','demo')`,
      [doctorId]
    );
    if (!doc) throw new HttpError(400, 'Please fix the highlighted fields.', { doctorId: 'Choose an active, verified doctor.' });
    await conn.query("UPDATE support_requests SET status = 'Escalated', escalated_doctor_id = ?, assigned_agent_id = COALESCE(assigned_agent_id, ?) WHERE id = ?",
      [doc.id, actor.role === 'support_agent' ? actor.userId : null, id]);
    await systemNote(conn, id, actor.userId, `Escalated to ${doc.name}.${note ? ` Note: ${note}` : ''}`);
    await notifications.notify(conn, doc.id, 'support_escalated',
      `Support asked you to help a patient (request #${id})${note ? `: ${note}` : '.'} The patient can book one of your free slots.`, '/doctor/dashboard');
    await notifications.notify(conn, r.patientId, 'support_status', `Support connected your request #${id} with ${doc.name}.`, `/support/${id}`);
  });
}

module.exports = { CATEGORIES, STATUSES, OPEN, VIEWS, create, listForPatient, listForStaff, get, addMessage, assign, setStatus, escalate };
