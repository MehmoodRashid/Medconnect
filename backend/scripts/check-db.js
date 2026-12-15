// Run: npm run check-db   - confirms the backend can reach MySQL, the schema exists,
// and (Stage 2) whether migration 001 and the seed data have been applied.
// Prints counts only - never emails, names or password hashes.
const pool = require('../src/config/db');

const STAGE2_COLUMNS = [
  ['users', 'display_name'],
  ['doctor_profiles', 'license_number'],
  ['doctor_profiles', 'verified_at'],
  ['doctor_profiles', 'verified_by'],
  ['appointments', 'rescheduled_from_id'],
  ['appointments', 'cancelled_by'],
  ['appointments', 'cancellation_reason'],
  ['notifications', 'link'],
  ['medicines', 'pack_quantity'],
  ['support_requests', 'appointment_id'],
  ['support_messages', 'is_system_note'],
];

const count = async (sql) => (await pool.query(sql))[0][0].n;

(async () => {
  try {
    const [[v]] = await pool.query('SELECT VERSION() AS version');
    const [tables] = await pool.query('SHOW TABLES');
    console.log(`Connected. MySQL version: ${v.version}`);
    console.log(`Tables found: ${tables.length} (expected 17 after migration 002, 15 before)`);

    // --- Stage 2 migration status
    const [cols] = await pool.query(
      `SELECT TABLE_NAME AS t, COLUMN_NAME AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()`
    );
    const have = new Set(cols.map((r) => `${r.t}.${r.c}`));
    const missing = STAGE2_COLUMNS.filter(([t, c]) => !have.has(`${t}.${c}`)).map(([t, c]) => `${t}.${c}`);
    const [[vs]] = await pool.query(
      `SELECT COLUMN_TYPE AS type FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'doctor_profiles' AND COLUMN_NAME = 'verification_status'`
    );
    const enumOk = vs && vs.type.includes("'verified'") && vs.type.includes("'rejected'");
    if (!missing.length && enumOk) {
      console.log(`Stage 2 migration 001: APPLIED (${STAGE2_COLUMNS.length}/${STAGE2_COLUMNS.length} columns, verification values OK)`);
    } else {
      console.log('Stage 2 migration 001: NOT APPLIED or incomplete');
      if (missing.length) console.log(`  Missing columns: ${missing.join(', ')}`);
      if (!enumOk) console.log('  doctor_profiles.verification_status lacks verified/rejected');
      console.log('  Run database/migrations/001_stage2.sql as root (see docs/stage2-step1.md).');
    }

    // --- Migration 002 (email OTP + refresh tokens)
    const has002 = have.has('users.email_verified_at') && tables.some((t) => Object.values(t)[0] === 'auth_otps') && tables.some((t) => Object.values(t)[0] === 'refresh_tokens');
    console.log(`Migration 002 (email OTP): ${has002 ? 'APPLIED' : 'NOT APPLIED - run database/migrations/002_auth_otp.sql as root (docs/fyp-update.md)'}`);
    if (has002) {
      console.log(`Accounts with unverified email: ${await count('SELECT COUNT(*) AS n FROM users WHERE email_verified_at IS NULL')}`);
    }

    // --- Existing data (counts only)
    const [roles] = await pool.query('SELECT role, COUNT(*) AS n FROM users GROUP BY role ORDER BY role');
    console.log(`Users by role: ${roles.map((r) => `${r.role}=${r.n}`).join(', ') || 'none'}`);
    console.log(`Patient profiles: ${await count('SELECT COUNT(*) AS n FROM patient_profiles')}`);
    console.log(`Patients missing a profile: ${await count(
      `SELECT COUNT(*) AS n FROM users u LEFT JOIN patient_profiles p ON p.user_id = u.id WHERE u.role = 'patient' AND p.user_id IS NULL`
    )} (expected 0)`);
    console.log(`Password hashes not in bcrypt format: ${await count(
      `SELECT COUNT(*) AS n FROM users WHERE password_hash NOT LIKE '$2a$%' AND password_hash NOT LIKE '$2b$%'`
    )} (expected 0)`);
    const [status] = await pool.query('SELECT verification_status AS s, COUNT(*) AS n FROM doctor_profiles GROUP BY verification_status');
    console.log(`Doctors by verification status: ${status.map((r) => `${r.s}=${r.n}`).join(', ') || 'none'}`);

    // --- Reference / sample data
    console.log(`Specialties: ${await count('SELECT COUNT(*) AS n FROM specialties')} (expected 12)`);
    console.log(`Symptom rules: ${await count('SELECT COUNT(*) AS n FROM symptom_specialty_rules')} (expected 81 after seed_stage2.sql)`);
    console.log(`Vendors: ${await count('SELECT COUNT(*) AS n FROM vendors')} (expected 4)`);
    console.log(`Medicines: ${await count('SELECT COUNT(*) AS n FROM medicines')} (expected 14)`);
    console.log(`Medicine prices: ${await count('SELECT COUNT(*) AS n FROM medicine_prices')} (expected 35)`);
    console.log(`Future availability slots: ${await count('SELECT COUNT(*) AS n FROM doctor_availability WHERE slot_date >= CURDATE()')}`);
    process.exit(0);
  } catch (err) {
    console.error('Database check failed:', err.code || err.message);
    console.error('Check DB_* values in backend/.env and that the MySQL service is running.');
    process.exit(1);
  }
})();
