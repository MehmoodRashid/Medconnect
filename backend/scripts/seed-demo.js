// Run: npm run seed-demo   - creates CLEARLY LABELLED demo data (synthetic, not real people).
// Safe to run again: existing accounts are skipped and never modified.
// Requires database/migrations/001_stage2.sql to have been applied (Stage 2).
const bcrypt = require('bcryptjs');
const pool = require('../src/config/db');

const DEMO_PASSWORD = 'Demo@12345'; // demo-only password for synthetic accounts

// verification_status 'demo' = synthetic account, shown to patients with a DEMO label.
const doctors = [
  { email: 'demo.doctor.general@medconnect.test', name: 'Dr. Demo General', specialty: 'General Physician', quals: 'DEMO ACCOUNT - MBBS (sample)', years: 8 },
  { email: 'demo.doctor.cardio@medconnect.test',  name: 'Dr. Demo Cardio',  specialty: 'Cardiology',        quals: 'DEMO ACCOUNT - MBBS, FCPS (sample)', years: 12 },
  { email: 'demo.doctor.neuro@medconnect.test',   name: 'Dr. Demo Neuro',   specialty: 'Neurology',         quals: 'DEMO ACCOUNT - MBBS, FCPS (sample)', years: 10 },
  { email: 'demo.doctor.gastro@medconnect.test',  name: 'Dr. Demo Gastro',  specialty: 'Gastroenterology',  quals: 'DEMO ACCOUNT - MBBS, FCPS (sample)', years: 9 },
  // Added in Stage 2 so every specialty the engine can recommend has at least one doctor.
  { email: 'demo.doctor.pulmo@medconnect.test',   name: 'Dr. Demo Pulmo',   specialty: 'Pulmonology',       quals: 'DEMO ACCOUNT - MBBS, FCPS (sample)', years: 7 },
  { email: 'demo.doctor.ortho@medconnect.test',   name: 'Dr. Demo Ortho',   specialty: 'Orthopedics',       quals: 'DEMO ACCOUNT - MBBS, FCPS (sample)', years: 11 },
  { email: 'demo.doctor.derma@medconnect.test',   name: 'Dr. Demo Derma',   specialty: 'Dermatology',       quals: 'DEMO ACCOUNT - MBBS, FCPS (sample)', years: 6 },
  { email: 'demo.doctor.ent@medconnect.test',     name: 'Dr. Demo ENT',     specialty: 'ENT',               quals: 'DEMO ACCOUNT - MBBS, FCPS (sample)', years: 9 },
  { email: 'demo.doctor.psych@medconnect.test',   name: 'Dr. Demo Psych',   specialty: 'Psychiatry',        quals: 'DEMO ACCOUNT - MBBS, FCPS (sample)', years: 8 },
  { email: 'demo.doctor.gyne@medconnect.test',    name: 'Dr. Demo Gyne',    specialty: 'Gynecology',        quals: 'DEMO ACCOUNT - MBBS, FCPS (sample)', years: 13 },
  { email: 'demo.doctor.uro@medconnect.test',     name: 'Dr. Demo Uro',     specialty: 'Urology',           quals: 'DEMO ACCOUNT - MBBS, FCPS (sample)', years: 10 },
  { email: 'demo.doctor.endo@medconnect.test',    name: 'Dr. Demo Endo',    specialty: 'Endocrinology',     quals: 'DEMO ACCOUNT - MBBS, FCPS (sample)', years: 9 },
];

// A self-registered-style doctor waiting for admin verification. Used later to test that
// unverified doctors are never shown to patients as verified specialists. No slots on purpose.
const pendingDoctor = {
  email: 'demo.doctor.pending@medconnect.test', name: 'Dr. Pending Verification (sample)',
  specialty: 'General Physician', quals: 'DEMO ACCOUNT - MBBS (sample, not yet verified)',
  years: 3, license: 'SAMPLE-LICENSE-0001',
};

// Staff accounts have no profile table; their name is stored in users.display_name.
const staff = [
  { email: 'demo.support@medconnect.test', role: 'support_agent', name: 'Demo Support Agent (sample)' },
  { email: 'demo.admin@medconnect.test',   role: 'admin',         name: 'Demo Admin (sample)' },
];

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

async function assertMigrationApplied() {
  const [rows] = await pool.query(
    `SELECT COUNT(*) AS n FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND ((TABLE_NAME = 'users' AND COLUMN_NAME = 'display_name')
          OR (TABLE_NAME = 'doctor_profiles' AND COLUMN_NAME = 'license_number')
          OR (TABLE_NAME = 'doctor_profiles' AND COLUMN_NAME = 'verification_status' AND COLUMN_TYPE LIKE '%''verified''%'))`
  );
  if (rows[0].n < 3) {
    throw new Error('Stage 2 migration not applied. Run database/migrations/001_stage2.sql as root first (see docs/stage2-step1.md).');
  }
  const [v] = await pool.query(
    "SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'email_verified_at'"
  );
  if (v[0].n < 1) throw new Error('Migration 002 not applied. Run database/migrations/002_auth_otp.sql as root first (see docs/fyp-update.md).');
}

// Demo accounts are synthetic: their (fake) email counts as verified. They still need the emailed
// login code, so point them at a real inbox with: npm run demo-emails -- you@gmail.com
async function markVerified(conn, userId) {
  await conn.query('UPDATE users SET email_verified_at = COALESCE(email_verified_at, NOW()) WHERE id = ?', [userId]);
}

async function findUserId(email) {
  const [rows] = await pool.query('SELECT id FROM users WHERE email = ?', [email]);
  return rows[0] ? rows[0].id : null;
}

async function specialtyId(name) {
  const [[sp]] = await pool.query('SELECT id FROM specialties WHERE name = ?', [name]);
  if (!sp) throw new Error(`Specialty "${name}" missing - run database/seed.sql first.`);
  return sp.id;
}

// Creates the users row and the profile row together, or neither (transaction).
async function createDoctor(d, hash, status) {
  const spId = await specialtyId(d.specialty);
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [u] = await conn.query("INSERT INTO users (email, password_hash, role) VALUES (?, ?, 'doctor')", [d.email, hash]);
    await markVerified(conn, u.insertId);
    await conn.query(
      `INSERT INTO doctor_profiles (user_id, full_name, specialty_id, qualifications, license_number, experience_years, verification_status)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [u.insertId, d.name, spId, d.quals, d.license || null, d.years, status]
    );
    await conn.commit();
    return u.insertId;
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
}

(async () => {
  const created = [];
  try {
    await assertMigrationApplied();
    const hash = await bcrypt.hash(DEMO_PASSWORD, 10);

    // Demo patient (unchanged from Stage 1)
    if (!(await findUserId('demo.patient@medconnect.test'))) {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const [u] = await conn.query("INSERT INTO users (email, password_hash, role) VALUES (?, ?, 'patient')", ['demo.patient@medconnect.test', hash]);
        await conn.query(
          `INSERT INTO patient_profiles (user_id, full_name, date_of_birth, gender, phone)
           VALUES (?, 'Demo Patient (sample)', '1998-05-14', 'prefer_not_to_say', '+923000000000')`, [u.insertId]);
        await markVerified(conn, u.insertId);
        await conn.commit();
        created.push('demo patient');
      } catch (err) {
        await conn.rollback().catch(() => {});
        throw err;
      } finally {
        conn.release();
      }
    }

    // Demo doctors + their slots
    for (const d of doctors) {
      let id = await findUserId(d.email);
      if (!id) {
        id = await createDoctor(d, hash, 'demo');
        created.push(d.name);
      }
      // Slots: next 5 days at 10:00 and 11:00 (INSERT IGNORE skips ones that already exist)
      for (let i = 1; i <= 5; i++) {
        const day = new Date(); day.setDate(day.getDate() + i);
        for (const [s, e] of [['10:00:00', '10:30:00'], ['11:00:00', '11:30:00']]) {
          await pool.query('INSERT IGNORE INTO doctor_availability (doctor_id, slot_date, start_time, end_time) VALUES (?, ?, ?, ?)', [id, ymd(day), s, e]);
        }
      }
    }

    // Unverified doctor (no slots)
    if (!(await findUserId(pendingDoctor.email))) {
      await createDoctor(pendingDoctor, hash, 'unverified');
      created.push(pendingDoctor.name);
    }

    // Support agent and admin
    for (const s of staff) {
      if (!(await findUserId(s.email))) {
        await pool.query('INSERT INTO users (email, password_hash, role, display_name, email_verified_at) VALUES (?, ?, ?, ?, NOW())', [s.email, hash, s.role, s.name]);
        created.push(s.name);
      }
    }

    console.log(created.length ? `Created: ${created.join(', ')}` : 'All demo accounts already existed - nothing created.');
    console.log('Demo time slots checked for the next 5 days (existing slots kept).');
    console.log(`Done. Demo password for all demo accounts: ${DEMO_PASSWORD}`);
    process.exit(0);
  } catch (err) {
    console.error('Seeding failed:', err.message);
    process.exit(1);
  }
})();
