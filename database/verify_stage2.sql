-- MedConnect - read-only checks after Stage 2 Step 1 (migration 001 + seed_stage2.sql)
-- Only SELECT statements; changes nothing. Shows counts, never password hashes.
--   SOURCE C:/path/to/medconnect/database/verify_stage2.sql;
USE medconnect;

-- 1. Still 15 tables
SELECT COUNT(*) AS tables_expect_15
  FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE();

-- 2. New columns (expect 11 rows)
SELECT TABLE_NAME, COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE
  FROM information_schema.COLUMNS
 WHERE TABLE_SCHEMA = DATABASE()
   AND (TABLE_NAME, COLUMN_NAME) IN (
     ('users','display_name'),
     ('doctor_profiles','license_number'), ('doctor_profiles','verified_at'), ('doctor_profiles','verified_by'),
     ('appointments','rescheduled_from_id'), ('appointments','cancelled_by'), ('appointments','cancellation_reason'),
     ('notifications','link'), ('medicines','pack_quantity'),
     ('support_requests','appointment_id'), ('support_messages','is_system_note'))
 ORDER BY TABLE_NAME, COLUMN_NAME;

-- 3. Doctor verification values (expect enum('unverified','demo','verified','rejected'))
SELECT COLUMN_TYPE AS verification_status_type
  FROM information_schema.COLUMNS
 WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'doctor_profiles' AND COLUMN_NAME = 'verification_status';

-- 4. New foreign keys (expect 4 rows)
SELECT TABLE_NAME, CONSTRAINT_NAME, REFERENCED_TABLE_NAME
  FROM information_schema.REFERENTIAL_CONSTRAINTS
 WHERE CONSTRAINT_SCHEMA = DATABASE()
   AND CONSTRAINT_NAME IN ('fk_doctor_verified_by','fk_appt_rescheduled_from','fk_appt_cancelled_by','fk_sr_appointment');

-- 5. Existing accounts are intact: compare these numbers with the ones you noted BEFORE the migration
SELECT role, COUNT(*) AS users FROM users GROUP BY role ORDER BY role;
SELECT COUNT(*) AS patient_profiles FROM patient_profiles;
SELECT COUNT(*) AS patients_without_profile_expect_0
  FROM users u LEFT JOIN patient_profiles p ON p.user_id = u.id
 WHERE u.role = 'patient' AND p.user_id IS NULL;
SELECT COUNT(*) AS non_bcrypt_hashes_expect_0
  FROM users WHERE password_hash NOT LIKE '$2a$%' AND password_hash NOT LIKE '$2b$%';

-- 6. Reference and sample data
SELECT
  (SELECT COUNT(*) FROM specialties)             AS specialties_expect_12,
  (SELECT COUNT(*) FROM symptom_specialty_rules) AS rules_expect_81,
  (SELECT COUNT(*) FROM vendors)                 AS vendors_expect_4,
  (SELECT COUNT(*) FROM medicines)               AS medicines_expect_14,
  (SELECT COUNT(*) FROM medicine_prices)         AS prices_expect_35;

-- 7. Rules per specialty (every specialty should appear)
SELECT s.name AS specialty, COUNT(r.id) AS rules
  FROM specialties s LEFT JOIN symptom_specialty_rules r ON r.specialty_id = s.id
 GROUP BY s.id, s.name ORDER BY s.name;

-- 8. Price comparison preview for one equivalent product (Paracetamol 500 mg tablet, 20 tablets)
SELECT m.brand_name, v.name AS vendor, p.listed_price, p.availability, p.delivery_charge,
       p.last_updated, DATEDIFF(CURDATE(), p.last_updated) AS days_old
  FROM medicine_prices p
  JOIN medicines m ON m.id = p.medicine_id
  JOIN vendors v   ON v.id = p.vendor_id
 WHERE m.generic_name = 'Paracetamol' AND m.strength = '500 mg'
   AND m.dosage_form = 'Tablet' AND m.pack_size = '20 tablets'
 ORDER BY p.listed_price IS NULL, p.listed_price;

-- 9. Demo accounts and doctor verification status (after npm run seed-demo)
SELECT u.role, COALESCE(d.full_name, u.display_name, '(patient)') AS name, d.verification_status
  FROM users u LEFT JOIN doctor_profiles d ON d.user_id = u.id
 WHERE u.email LIKE '%@medconnect.test'
 ORDER BY u.role, name;
