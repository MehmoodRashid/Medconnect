-- =====================================================================
-- MedConnect migration 001 - Stage 2 schema additions (MySQL 8.0+)
-- =====================================================================
-- SAFE TO RE-RUN. Additive only:
--   * no DROP TABLE, no TRUNCATE, no DELETE, no UPDATE of existing rows
--   * every column / foreign key is added only if it does not exist yet
--   * existing users, password hashes, profiles and appointments are untouched
--   * the database still has 15 tables afterwards (no new tables)
--
-- Run as root (the app user medconnect_app has no ALTER permission, on purpose):
--   mysql -u root -p
--   SOURCE C:/path/to/medconnect/database/migrations/001_stage2.sql;
--
-- Take a backup first (see docs/stage2-step1.md).
-- =====================================================================

USE medconnect;

-- ---------------------------------------------------------------------
-- Temporary helper procedures (removed again at the end of this file)
-- ---------------------------------------------------------------------
DROP PROCEDURE IF EXISTS mc_add_column;
DROP PROCEDURE IF EXISTS mc_add_foreign_key;
DROP PROCEDURE IF EXISTS mc_extend_doctor_verification;

DELIMITER //

-- Adds a column only if the table does not already have it.
CREATE PROCEDURE mc_add_column(IN p_table VARCHAR(64), IN p_column VARCHAR(64), IN p_definition TEXT)
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = p_table AND COLUMN_NAME = p_column
  ) THEN
    SET @mc_sql = CONCAT('ALTER TABLE `', p_table, '` ADD COLUMN `', p_column, '` ', p_definition);
    PREPARE mc_stmt FROM @mc_sql;
    EXECUTE mc_stmt;
    DEALLOCATE PREPARE mc_stmt;
    SELECT CONCAT('ADDED   column ', p_table, '.', p_column) AS migration_step;
  ELSE
    SELECT CONCAT('SKIPPED column ', p_table, '.', p_column, ' (already exists)') AS migration_step;
  END IF;
END //

-- Adds a named foreign key only if a constraint with that name does not exist yet.
CREATE PROCEDURE mc_add_foreign_key(IN p_table VARCHAR(64), IN p_name VARCHAR(64), IN p_definition TEXT)
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.TABLE_CONSTRAINTS
     WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = p_table
       AND CONSTRAINT_NAME = p_name AND CONSTRAINT_TYPE = 'FOREIGN KEY'
  ) THEN
    SET @mc_sql = CONCAT('ALTER TABLE `', p_table, '` ADD CONSTRAINT `', p_name, '` ', p_definition);
    PREPARE mc_stmt FROM @mc_sql;
    EXECUTE mc_stmt;
    DEALLOCATE PREPARE mc_stmt;
    SELECT CONCAT('ADDED   foreign key ', p_name) AS migration_step;
  ELSE
    SELECT CONCAT('SKIPPED foreign key ', p_name, ' (already exists)') AS migration_step;
  END IF;
END //

-- Adds the 'verified' and 'rejected' values to doctor_profiles.verification_status.
-- New ENUM values are appended at the END of the list, so every existing row keeps
-- its current value ('unverified' or 'demo') and MySQL can apply it without rebuilding data.
CREATE PROCEDURE mc_extend_doctor_verification()
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'doctor_profiles'
       AND COLUMN_NAME = 'verification_status' AND COLUMN_TYPE LIKE '%''rejected''%'
  ) THEN
    ALTER TABLE doctor_profiles
      MODIFY COLUMN verification_status
        ENUM('unverified','demo','verified','rejected') NOT NULL DEFAULT 'unverified';
    SELECT 'ADDED   values verified/rejected to doctor_profiles.verification_status' AS migration_step;
  ELSE
    SELECT 'SKIPPED doctor_profiles.verification_status (already extended)' AS migration_step;
  END IF;
END //

DELIMITER ;

-- ---------------------------------------------------------------------
-- 1. users: a display name for staff accounts (support agents, admins).
--    Patients and doctors keep using the name in their profile table.
-- ---------------------------------------------------------------------
CALL mc_add_column('users', 'display_name', 'VARCHAR(120) NULL AFTER role');

-- ---------------------------------------------------------------------
-- 2. doctor_profiles: self-registration + admin verification (decision 1).
--    Self-registered doctors start as 'unverified'. Only an admin can set
--    'verified' or 'rejected'. 'demo' marks the synthetic demo accounts.
-- ---------------------------------------------------------------------
CALL mc_extend_doctor_verification();
CALL mc_add_column('doctor_profiles', 'license_number', 'VARCHAR(50) NULL AFTER qualifications');
CALL mc_add_column('doctor_profiles', 'verified_at',    'TIMESTAMP NULL DEFAULT NULL AFTER verification_status');
CALL mc_add_column('doctor_profiles', 'verified_by',    'INT UNSIGNED NULL AFTER verified_at');
CALL mc_add_foreign_key('doctor_profiles', 'fk_doctor_verified_by',
  'FOREIGN KEY (verified_by) REFERENCES users(id) ON DELETE SET NULL');

-- ---------------------------------------------------------------------
-- 3. appointments: rescheduling link and cancellation record (FR-V5, FR-V6, FR-S4).
--    A reschedule marks the old row 'Rescheduled' and creates a new row that points
--    back to it, so the full history is kept. The existing double-booking guard
--    (active_slot_id + uq_active_slot) is not changed.
-- ---------------------------------------------------------------------
CALL mc_add_column('appointments', 'rescheduled_from_id', 'INT UNSIGNED NULL AFTER submission_id');
CALL mc_add_column('appointments', 'cancelled_by',        'INT UNSIGNED NULL AFTER meeting_link');
CALL mc_add_column('appointments', 'cancellation_reason', 'VARCHAR(255) NULL AFTER cancelled_by');
CALL mc_add_foreign_key('appointments', 'fk_appt_rescheduled_from',
  'FOREIGN KEY (rescheduled_from_id) REFERENCES appointments(id) ON DELETE SET NULL');
CALL mc_add_foreign_key('appointments', 'fk_appt_cancelled_by',
  'FOREIGN KEY (cancelled_by) REFERENCES users(id) ON DELETE SET NULL');

-- ---------------------------------------------------------------------
-- 4. notifications: optional in-app link (e.g. /appointments/12) so a
--    notification can open the related page.
-- ---------------------------------------------------------------------
CALL mc_add_column('notifications', 'link', 'VARCHAR(255) NULL AFTER message');

-- ---------------------------------------------------------------------
-- 5. medicines: number of units in a pack, so a unit price can be shown
--    when pack sizes differ (proposal 7.4). pack_size stays as display text.
--    generic_name is used as the active ingredient for equivalence (FR-P2).
-- ---------------------------------------------------------------------
CALL mc_add_column('medicines', 'pack_quantity', 'SMALLINT UNSIGNED NULL AFTER pack_size');

-- ---------------------------------------------------------------------
-- 6. support_requests: optional link to the appointment the request is about (FR-S4).
-- ---------------------------------------------------------------------
CALL mc_add_column('support_requests', 'appointment_id', 'INT UNSIGNED NULL AFTER category');
CALL mc_add_foreign_key('support_requests', 'fk_sr_appointment',
  'FOREIGN KEY (appointment_id) REFERENCES appointments(id) ON DELETE SET NULL');

-- ---------------------------------------------------------------------
-- 7. support_messages: system notes record agent actions in the thread
--    ("Agent cancelled appointment #12 at the patient's request") (FR-S4).
-- ---------------------------------------------------------------------
CALL mc_add_column('support_messages', 'is_system_note', 'TINYINT(1) NOT NULL DEFAULT 0 AFTER message');

-- ---------------------------------------------------------------------
-- Clean up helpers
-- ---------------------------------------------------------------------
DROP PROCEDURE IF EXISTS mc_add_column;
DROP PROCEDURE IF EXISTS mc_add_foreign_key;
DROP PROCEDURE IF EXISTS mc_extend_doctor_verification;

-- Summary: expect 15 tables, 11 new columns and 4 new foreign keys.
SELECT COUNT(*) AS tables_in_medconnect
  FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE();

SELECT COUNT(*) AS new_columns_present_expect_11
  FROM information_schema.COLUMNS
 WHERE TABLE_SCHEMA = DATABASE()
   AND (TABLE_NAME, COLUMN_NAME) IN (
     ('users','display_name'),
     ('doctor_profiles','license_number'), ('doctor_profiles','verified_at'), ('doctor_profiles','verified_by'),
     ('appointments','rescheduled_from_id'), ('appointments','cancelled_by'), ('appointments','cancellation_reason'),
     ('notifications','link'),
     ('medicines','pack_quantity'),
     ('support_requests','appointment_id'),
     ('support_messages','is_system_note')
   );

SELECT COUNT(*) AS new_foreign_keys_present_expect_4
  FROM information_schema.TABLE_CONSTRAINTS
 WHERE CONSTRAINT_SCHEMA = DATABASE() AND CONSTRAINT_TYPE = 'FOREIGN KEY'
   AND CONSTRAINT_NAME IN ('fk_doctor_verified_by','fk_appt_rescheduled_from','fk_appt_cancelled_by','fk_sr_appointment');

SELECT COLUMN_TYPE AS doctor_verification_values
  FROM information_schema.COLUMNS
 WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'doctor_profiles' AND COLUMN_NAME = 'verification_status';
