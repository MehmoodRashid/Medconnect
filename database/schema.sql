-- MedConnect database schema (MySQL 8.0+)
-- Sections: A = FYP-I (used now), B = FYP-II (created now, implemented later)

CREATE DATABASE IF NOT EXISTS medconnect
  CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
USE medconnect;

-- ============================ A. FYP-I ============================

-- One login account per person. The role decides what the API allows (FR-A1).
CREATE TABLE IF NOT EXISTS users (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  email         VARCHAR(255) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,            -- bcrypt hash, never the password
  role          ENUM('patient','doctor','support_agent','admin') NOT NULL,
  is_active     TINYINT(1) NOT NULL DEFAULT 1,
  created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_users_email (email)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS specialties (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name        VARCHAR(100) NOT NULL,
  description VARCHAR(500) NULL,
  UNIQUE KEY uq_specialties_name (name)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS patient_profiles (
  user_id                 INT UNSIGNED PRIMARY KEY,
  full_name               VARCHAR(120) NOT NULL,
  date_of_birth           DATE NOT NULL,
  gender                  ENUM('male','female','other','prefer_not_to_say') NOT NULL,
  phone                   VARCHAR(20) NOT NULL,
  address                 VARCHAR(255) NULL,
  emergency_contact_name  VARCHAR(120) NULL,
  emergency_contact_phone VARCHAR(20) NULL,
  known_conditions        TEXT NULL,               -- basic health history (proposal Feature 1)
  allergies               TEXT NULL,
  CONSTRAINT fk_patient_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS doctor_profiles (
  user_id             INT UNSIGNED PRIMARY KEY,
  full_name           VARCHAR(120) NOT NULL,
  specialty_id        INT UNSIGNED NOT NULL,
  qualifications      VARCHAR(500) NOT NULL,
  experience_years    TINYINT UNSIGNED NULL,
  bio                 TEXT NULL,
  phone               VARCHAR(20) NULL,
  -- Credentials are not verified in the prototype, so accounts are labelled honestly.
  verification_status ENUM('unverified','demo') NOT NULL DEFAULT 'unverified',
  CONSTRAINT fk_doctor_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_doctor_specialty FOREIGN KEY (specialty_id) REFERENCES specialties(id),
  KEY idx_doctor_specialty (specialty_id)
) ENGINE=InnoDB;

-- One row per completed questionnaire.
CREATE TABLE IF NOT EXISTS questionnaire_submissions (
  id                       INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  patient_id               INT UNSIGNED NOT NULL,
  main_complaint           VARCHAR(255) NOT NULL,
  emergency_flagged        TINYINT(1) NOT NULL DEFAULT 0,
  recommended_specialty_id INT UNSIGNED NULL,
  recommendation_details   JSON NULL,              -- which answers/rules led to the result
  created_at               TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_sub_patient FOREIGN KEY (patient_id) REFERENCES patient_profiles(user_id) ON DELETE CASCADE,
  CONSTRAINT fk_sub_specialty FOREIGN KEY (recommended_specialty_id) REFERENCES specialties(id),
  KEY idx_sub_patient (patient_id, created_at)
) ENGINE=InnoDB;

-- One row per answered question (key/value, so the question flow can change without altering tables).
CREATE TABLE IF NOT EXISTS questionnaire_responses (
  id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  submission_id  INT UNSIGNED NOT NULL,
  question_key   VARCHAR(80) NOT NULL,
  answer_value   JSON NOT NULL,
  CONSTRAINT fk_resp_sub FOREIGN KEY (submission_id) REFERENCES questionnaire_submissions(id) ON DELETE CASCADE,
  UNIQUE KEY uq_resp (submission_id, question_key)
) ENGINE=InnoDB;

-- Editable symptom -> specialty reference used by the rule engine (Stage 3).
CREATE TABLE IF NOT EXISTS symptom_specialty_rules (
  id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  symptom_key  VARCHAR(80) NOT NULL,
  body_area    VARCHAR(80) NULL,
  specialty_id INT UNSIGNED NOT NULL,
  weight       TINYINT UNSIGNED NOT NULL DEFAULT 1,
  explanation  VARCHAR(255) NOT NULL,
  is_active    TINYINT(1) NOT NULL DEFAULT 1,
  CONSTRAINT fk_rule_specialty FOREIGN KEY (specialty_id) REFERENCES specialties(id),
  KEY idx_rule_symptom (symptom_key)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS doctor_availability (
  id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  doctor_id  INT UNSIGNED NOT NULL,
  slot_date  DATE NOT NULL,
  start_time TIME NOT NULL,
  end_time   TIME NOT NULL,
  CONSTRAINT fk_slot_doctor FOREIGN KEY (doctor_id) REFERENCES doctor_profiles(user_id) ON DELETE CASCADE,
  UNIQUE KEY uq_slot (doctor_id, slot_date, start_time),
  CONSTRAINT chk_slot_times CHECK (end_time > start_time)
) ENGINE=InnoDB;

-- Virtual appointments are stored here with mode + meeting_link (link used in FYP-II).
-- Double-booking protection: active_slot_id equals availability_id only while the
-- appointment is Requested/Scheduled, otherwise NULL. The UNIQUE index on it means the
-- database itself refuses a second active appointment for the same slot.
CREATE TABLE IF NOT EXISTS appointments (
  id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  patient_id      INT UNSIGNED NOT NULL,
  doctor_id       INT UNSIGNED NOT NULL,
  availability_id INT UNSIGNED NOT NULL,
  submission_id   INT UNSIGNED NULL,
  mode            ENUM('virtual') NOT NULL DEFAULT 'virtual',
  status          ENUM('Requested','Scheduled','Completed','Cancelled','Rescheduled') NOT NULL DEFAULT 'Requested',
  reason          VARCHAR(500) NULL,
  meeting_link    VARCHAR(500) NULL,               -- FYP-II
  created_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  active_slot_id  INT UNSIGNED GENERATED ALWAYS AS
                    (CASE WHEN status IN ('Requested','Scheduled') THEN availability_id ELSE NULL END) STORED,
  UNIQUE KEY uq_active_slot (active_slot_id),
  CONSTRAINT fk_appt_patient FOREIGN KEY (patient_id) REFERENCES patient_profiles(user_id),
  CONSTRAINT fk_appt_doctor FOREIGN KEY (doctor_id) REFERENCES doctor_profiles(user_id),
  CONSTRAINT fk_appt_slot FOREIGN KEY (availability_id) REFERENCES doctor_availability(id),
  CONSTRAINT fk_appt_submission FOREIGN KEY (submission_id) REFERENCES questionnaire_submissions(id) ON DELETE SET NULL,
  KEY idx_appt_patient (patient_id, status),
  KEY idx_appt_doctor (doctor_id, status)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS notifications (
  id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id    INT UNSIGNED NOT NULL,
  type       VARCHAR(50) NOT NULL,
  message    VARCHAR(500) NOT NULL,
  is_read    TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_notif_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  KEY idx_notif_user (user_id, is_read)
) ENGINE=InnoDB;

-- ============== B. FYP-II (designed now, implemented later) ==============

CREATE TABLE IF NOT EXISTS medicines (
  id                    INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  generic_name          VARCHAR(150) NOT NULL,
  brand_name            VARCHAR(150) NULL,
  category              VARCHAR(100) NULL,
  strength              VARCHAR(50) NULL,
  dosage_form           VARCHAR(50) NULL,
  pack_size             VARCHAR(50) NULL,
  manufacturer          VARCHAR(150) NULL,
  prescription_required TINYINT(1) NOT NULL DEFAULT 0,
  KEY idx_med_generic (generic_name),
  KEY idx_med_brand (brand_name)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS vendors (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name          VARCHAR(150) NOT NULL,
  contact_info  VARCHAR(255) NULL,
  website       VARCHAR(255) NULL,
  delivery_info VARCHAR(255) NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS medicine_prices (
  id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  medicine_id     INT UNSIGNED NOT NULL,
  vendor_id       INT UNSIGNED NOT NULL,
  listed_price    DECIMAL(10,2) NULL,
  availability    ENUM('in_stock','out_of_stock','unknown') NOT NULL DEFAULT 'unknown',
  delivery_charge DECIMAL(10,2) NULL,
  data_source     ENUM('vendor_provided','sample_data') NOT NULL DEFAULT 'sample_data',
  last_updated    DATE NOT NULL,
  CONSTRAINT fk_price_med FOREIGN KEY (medicine_id) REFERENCES medicines(id) ON DELETE CASCADE,
  CONSTRAINT fk_price_vendor FOREIGN KEY (vendor_id) REFERENCES vendors(id) ON DELETE CASCADE,
  UNIQUE KEY uq_med_vendor (medicine_id, vendor_id)
) ENGINE=InnoDB;

-- Support agents are rows in users with role = 'support_agent'.
CREATE TABLE IF NOT EXISTS support_requests (
  id                   INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  patient_id           INT UNSIGNED NOT NULL,
  category             ENUM('find_doctor','appointment','technical','general') NOT NULL,
  description          TEXT NOT NULL,
  status               ENUM('New','Assigned','In Progress','Escalated','Resolved','Closed') NOT NULL DEFAULT 'New',
  assigned_agent_id    INT UNSIGNED NULL,
  escalated_doctor_id  INT UNSIGNED NULL,
  created_at           TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at           TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_sr_patient FOREIGN KEY (patient_id) REFERENCES patient_profiles(user_id),
  CONSTRAINT fk_sr_agent FOREIGN KEY (assigned_agent_id) REFERENCES users(id),
  CONSTRAINT fk_sr_doctor FOREIGN KEY (escalated_doctor_id) REFERENCES doctor_profiles(user_id),
  KEY idx_sr_status (status)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS support_messages (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  request_id  INT UNSIGNED NOT NULL,
  sender_id   INT UNSIGNED NOT NULL,
  message     TEXT NOT NULL,
  sent_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_sm_request FOREIGN KEY (request_id) REFERENCES support_requests(id) ON DELETE CASCADE,
  CONSTRAINT fk_sm_sender FOREIGN KEY (sender_id) REFERENCES users(id),
  KEY idx_sm_request (request_id, sent_at)
) ENGINE=InnoDB;
