-- =====================================================================
-- MedConnect migration 002 - email OTP verification + refresh tokens (MySQL 8.0+)
-- =====================================================================
-- WHY: login and sign-up now need a one-time code sent by email, and sessions use a short
-- access token plus a refresh token. That needs somewhere to store:
--   * whether an account's email address has been verified  -> users.email_verified_at
--   * the (hashed) one-time codes                            -> auth_otps       (new table)
--   * the (hashed) refresh tokens                            -> refresh_tokens  (new table)
--
-- SAFE TO RE-RUN. Additive only: no DROP, no TRUNCATE, no DELETE. Existing tables and rows
-- are kept. The database goes from 15 to 17 tables.
--
-- Existing accounts: when users.email_verified_at is first added, every account that exists
-- at that moment is marked verified (email_verified_at = created_at), so current patients,
-- doctors, agents and admins can still log in. This only fills the NEW column; no other
-- column of any existing row is changed. Accounts created afterwards start unverified.
--
-- Run as root, after a backup (see docs/fyp-update.md):
--   SOURCE C:/path/to/medconnect/database/migrations/002_auth_otp.sql;
-- =====================================================================

USE medconnect;

DROP PROCEDURE IF EXISTS mc_add_email_verified;
DELIMITER //
CREATE PROCEDURE mc_add_email_verified()
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'email_verified_at'
  ) THEN
    ALTER TABLE users ADD COLUMN email_verified_at TIMESTAMP NULL DEFAULT NULL AFTER is_active;
    -- One-time backfill, only in the run that adds the column.
    UPDATE users SET email_verified_at = created_at WHERE email_verified_at IS NULL;
    SELECT CONCAT('ADDED   users.email_verified_at; existing accounts marked verified: ', ROW_COUNT()) AS migration_step;
  ELSE
    SELECT 'SKIPPED users.email_verified_at (already exists; no rows changed)' AS migration_step;
  END IF;
END //
DELIMITER ;

CALL mc_add_email_verified();
DROP PROCEDURE IF EXISTS mc_add_email_verified;

-- One-time codes. The code itself is never stored: code_hash = HMAC-SHA256(server secret, challenge + code).
-- A row is one "challenge" (one login or one sign-up verification); resending replaces its code.
CREATE TABLE IF NOT EXISTS auth_otps (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  challenge_id  CHAR(32) NOT NULL,                  -- random id given to the browser
  user_id       INT UNSIGNED NOT NULL,
  purpose       ENUM('register','login') NOT NULL,
  code_hash     CHAR(64) NOT NULL,
  attempts      TINYINT UNSIGNED NOT NULL DEFAULT 0, -- wrong codes entered (max 5)
  send_count    TINYINT UNSIGNED NOT NULL DEFAULT 1, -- emails sent for this challenge (max 5)
  sent_at       DATETIME NOT NULL,                  -- last send (60-second resend cooldown)
  expires_at    DATETIME NOT NULL,                  -- 5 minutes after the last send
  consumed_at   DATETIME NULL,                      -- set when used: single use
  created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_otp_challenge (challenge_id),
  KEY idx_otp_user (user_id, purpose),
  CONSTRAINT fk_otp_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Refresh tokens. Only a SHA-256 hash is stored; each use replaces the token (rotation),
-- logout revokes it, and re-using an old token revokes all of that user's tokens.
CREATE TABLE IF NOT EXISTS refresh_tokens (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id     INT UNSIGNED NOT NULL,
  token_hash  CHAR(64) NOT NULL,
  expires_at  DATETIME NOT NULL,
  revoked_at  DATETIME NULL,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_refresh_hash (token_hash),
  KEY idx_refresh_user (user_id),
  CONSTRAINT fk_refresh_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- The app user needs no new grants (SELECT/INSERT/UPDATE/DELETE on medconnect.* already covers new tables).

SELECT COUNT(*) AS tables_expect_17 FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE();
SELECT COUNT(*) AS users_total,
       SUM(email_verified_at IS NOT NULL) AS users_verified,
       SUM(email_verified_at IS NULL) AS users_unverified
  FROM users;
