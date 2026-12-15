-- =====================================================================
-- MedConnect Stage 2 reference + sample data (MySQL 8.0+)
-- =====================================================================
-- Run AFTER database/migrations/001_stage2.sql, as root:
--   SOURCE C:/path/to/medconnect/database/seed_stage2.sql;
--
-- SAFE TO RE-RUN: every insert is "insert only if missing" (WHERE NOT EXISTS).
-- Existing rows are never updated, overwritten or deleted. Running it twice
-- gives the same row counts as running it once.
--
-- Contents
--   A. symptom_specialty_rules  - reference mapping for the rule-based engine
--   B. vendors                  - FICTIONAL sample pharmacies
--   C. medicines                - sample catalogue entries (generic names are real
--                                 medicines; brands/manufacturers are placeholders)
--   D. medicine_prices          - INVENTED sample prices for testing the comparison
--
-- IMPORTANT
--   * Rules are a prototype triage reference written for this project. They map
--     symptoms to the TYPE of specialist commonly consulted. They are not
--     diagnoses. Review them with your supervisor against a medical reference
--     (proposal risk #1) before final submission.
--   * Prices are made up for testing (data_source = 'sample_data'). They are not
--     real market prices. Prescription flags are sample values chosen
--     conservatively; confirm against the local regulator (DRAP) before any real use.
--   * No dosage or treatment instructions are stored anywhere.
-- =====================================================================

USE medconnect;

-- =====================================================================
-- A. Symptom -> specialty rules
--    symptom_key = what the questionnaire records; body_area is used only with
--    symptom_key 'pain' (where the pain is). weight 1-3 = how strongly the
--    symptom points to that specialty. The engine adds weights per specialty.
--    Red-flag / emergency symptoms are ALSO handled separately in code (Step 2)
--    so an emergency warning never depends on these weights.
-- =====================================================================
DROP TEMPORARY TABLE IF EXISTS tmp_rules;
CREATE TEMPORARY TABLE tmp_rules (
  symptom_key VARCHAR(80)  NOT NULL,
  body_area   VARCHAR(80)  NULL,
  specialty   VARCHAR(100) NOT NULL,
  weight      TINYINT UNSIGNED NOT NULL,
  explanation VARCHAR(255) NOT NULL
);

INSERT INTO tmp_rules (symptom_key, body_area, specialty, weight, explanation) VALUES
-- Pain, by location
('pain', 'head',        'Neurology',          2, 'Ongoing or unusual headaches are commonly assessed by a neurologist (brain and nerve specialist).'),
('pain', 'head',        'General Physician',  1, 'A general physician can assess common headaches and refer you onward if needed.'),
('pain', 'chest',       'Cardiology',         3, 'Chest pain is usually assessed by a cardiologist (heart specialist) to check for heart-related causes.'),
('pain', 'chest',       'Pulmonology',        1, 'Chest pain can sometimes be related to the lungs, which a pulmonologist assesses.'),
('pain', 'abdomen',     'Gastroenterology',   3, 'Stomach and abdominal pain is commonly assessed by a gastroenterologist (digestive system specialist).'),
('pain', 'abdomen',     'General Physician',  1, 'A general physician can examine abdominal pain first and refer you if needed.'),
('pain', 'pelvis',      'Gynecology',         2, 'Lower abdominal or pelvic pain in women is often assessed by a gynecologist.'),
('pain', 'pelvis',      'Urology',            2, 'Lower abdominal or pelvic pain can relate to the urinary tract, which a urologist assesses.'),
('pain', 'pelvis',      'Gastroenterology',   1, 'Lower abdominal pain can also come from the bowel, which a gastroenterologist assesses.'),
('pain', 'back',        'Orthopedics',        2, 'Back pain is commonly assessed by an orthopedic specialist (bones, joints and muscles).'),
('pain', 'flank',       'Urology',            2, 'Pain in the side of the back (flank) can relate to the kidneys, which a urologist assesses.'),
('pain', 'joints',      'Orthopedics',        3, 'Joint pain is commonly assessed by an orthopedic specialist.'),
('pain', 'neck',        'Orthopedics',        2, 'Neck pain is commonly assessed by an orthopedic specialist.'),
('pain', 'muscles',     'Orthopedics',        2, 'Muscle pain is commonly assessed by an orthopedic specialist.'),
('pain', 'muscles',     'General Physician',  1, 'Widespread muscle aches can be checked first by a general physician.'),
('pain', 'ear',         'ENT',                3, 'Ear pain is commonly assessed by an ENT (ear, nose and throat) specialist.'),
('pain', 'skin',        'Dermatology',        2, 'Painful skin problems are commonly assessed by a dermatologist (skin specialist).'),
-- General
('fever',                     NULL, 'General Physician',  2, 'Fever is usually assessed first by a general physician.'),
('fatigue',                   NULL, 'General Physician',  2, 'Ongoing tiredness is usually assessed first by a general physician.'),
('fatigue',                   NULL, 'Endocrinology',      1, 'Long-lasting tiredness can sometimes relate to hormones, which an endocrinologist assesses.'),
('unexplained_weight_change', NULL, 'Endocrinology',      2, 'Unexplained weight change is often assessed by an endocrinologist (hormone specialist).'),
('unexplained_weight_change', NULL, 'General Physician',  1, 'A general physician can assess unexplained weight change first.'),
-- Heart and circulation
('palpitations',              NULL, 'Cardiology',         3, 'A racing or irregular heartbeat is commonly assessed by a cardiologist.'),
('shortness_of_breath',       NULL, 'Pulmonology',        3, 'Shortness of breath is commonly assessed by a pulmonologist (lung specialist).'),
('shortness_of_breath',       NULL, 'Cardiology',         2, 'Shortness of breath can also relate to the heart, which a cardiologist assesses.'),
('leg_swelling',              NULL, 'Cardiology',         2, 'Swelling in the legs or ankles is often assessed by a cardiologist.'),
('fainting',                  NULL, 'Cardiology',         2, 'Fainting can relate to heart rhythm or blood pressure, which a cardiologist assesses.'),
('fainting',                  NULL, 'Neurology',          2, 'Fainting or blackouts can also be assessed by a neurologist.'),
-- Brain and nerves
('dizziness',                 NULL, 'Neurology',          2, 'Dizziness is commonly assessed by a neurologist.'),
('dizziness',                 NULL, 'ENT',                1, 'Dizziness or spinning sensations can relate to the inner ear, which an ENT specialist assesses.'),
('dizziness',                 NULL, 'Cardiology',         1, 'Dizziness can sometimes relate to blood pressure or the heart.'),
('numbness_tingling',         NULL, 'Neurology',          3, 'Numbness or tingling is commonly assessed by a neurologist.'),
('one_sided_weakness',        NULL, 'Neurology',          3, 'Weakness on one side of the body needs urgent assessment; nerve and brain problems are handled by a neurologist.'),
('seizure',                   NULL, 'Neurology',          3, 'Seizures or fits are assessed by a neurologist.'),
('memory_problems',           NULL, 'Neurology',          2, 'Memory problems are commonly assessed by a neurologist.'),
('memory_problems',           NULL, 'Psychiatry',         1, 'Memory and concentration problems can also be assessed by a psychiatrist.'),
('tremor',                    NULL, 'Neurology',          2, 'Shaking or tremor is commonly assessed by a neurologist.'),
-- Digestive system
('nausea_vomiting',           NULL, 'Gastroenterology',   2, 'Nausea or vomiting is commonly assessed by a gastroenterologist.'),
('nausea_vomiting',           NULL, 'General Physician',  1, 'Short-term nausea or vomiting can be assessed first by a general physician.'),
('diarrhea',                  NULL, 'Gastroenterology',   2, 'Diarrhea is commonly assessed by a gastroenterologist.'),
('constipation',              NULL, 'Gastroenterology',   2, 'Constipation is commonly assessed by a gastroenterologist.'),
('heartburn',                 NULL, 'Gastroenterology',   3, 'Heartburn or acid reflux is commonly assessed by a gastroenterologist.'),
('blood_in_stool',            NULL, 'Gastroenterology',   3, 'Blood in the stool should be assessed by a gastroenterologist.'),
('yellow_skin_eyes',          NULL, 'Gastroenterology',   3, 'Yellowing of the skin or eyes can relate to the liver, which a gastroenterologist assesses.'),
-- Lungs
('cough',                     NULL, 'Pulmonology',        2, 'A persistent cough is commonly assessed by a pulmonologist.'),
('cough',                     NULL, 'General Physician',  1, 'A short-term cough can be assessed first by a general physician.'),
('wheezing',                  NULL, 'Pulmonology',        3, 'Wheezing is commonly assessed by a pulmonologist.'),
('coughing_blood',            NULL, 'Pulmonology',        3, 'Coughing up blood should be assessed by a pulmonologist.'),
-- Bones and joints
('joint_stiffness',           NULL, 'Orthopedics',        2, 'Joint stiffness is commonly assessed by an orthopedic specialist.'),
('limited_movement',          NULL, 'Orthopedics',        2, 'Difficulty moving a joint or limb is commonly assessed by an orthopedic specialist.'),
-- Skin
('skin_rash',                 NULL, 'Dermatology',        3, 'Skin rashes are commonly assessed by a dermatologist.'),
('itching',                   NULL, 'Dermatology',        2, 'Persistent itching is commonly assessed by a dermatologist.'),
('hair_loss',                 NULL, 'Dermatology',        2, 'Hair loss is commonly assessed by a dermatologist.'),
('hair_loss',                 NULL, 'Endocrinology',      1, 'Hair loss can sometimes relate to hormones, which an endocrinologist assesses.'),
('acne',                      NULL, 'Dermatology',        3, 'Acne is commonly assessed by a dermatologist.'),
('mole_change',               NULL, 'Dermatology',        3, 'A mole that changes in size, shape or colour should be checked by a dermatologist.'),
-- Ear, nose and throat
('hearing_loss',              NULL, 'ENT',                3, 'Hearing problems are commonly assessed by an ENT specialist.'),
('ringing_in_ears',           NULL, 'ENT',                2, 'Ringing in the ears is commonly assessed by an ENT specialist.'),
('nasal_congestion',          NULL, 'ENT',                2, 'Long-lasting blocked nose is commonly assessed by an ENT specialist.'),
('sore_throat',               NULL, 'ENT',                2, 'A persistent sore throat is commonly assessed by an ENT specialist.'),
('sore_throat',               NULL, 'General Physician',  1, 'A short-term sore throat can be assessed first by a general physician.'),
('sinus_pressure',            NULL, 'ENT',                2, 'Sinus pressure or facial pain is commonly assessed by an ENT specialist.'),
-- Mental health
('low_mood',                  NULL, 'Psychiatry',         3, 'Ongoing low mood is commonly assessed by a psychiatrist or mental health professional.'),
('anxiety',                   NULL, 'Psychiatry',         3, 'Ongoing anxiety or worry is commonly assessed by a psychiatrist or mental health professional.'),
('sleep_problems',            NULL, 'Psychiatry',         2, 'Long-term sleep problems can be assessed by a psychiatrist.'),
('sleep_problems',            NULL, 'General Physician',  1, 'Sleep problems can be assessed first by a general physician.'),
('self_harm_thoughts',        NULL, 'Psychiatry',         3, 'Thoughts of self-harm need prompt support from a mental health professional.'),
-- Women's health
('irregular_periods',         NULL, 'Gynecology',         3, 'Irregular periods are commonly assessed by a gynecologist.'),
('irregular_periods',         NULL, 'Endocrinology',      1, 'Irregular periods can sometimes relate to hormones, which an endocrinologist assesses.'),
('pregnancy_related',         NULL, 'Gynecology',         3, 'Pregnancy-related concerns are assessed by a gynecologist.'),
('abnormal_vaginal_discharge',NULL, 'Gynecology',         3, 'Unusual vaginal discharge is commonly assessed by a gynecologist.'),
-- Urinary
('painful_urination',         NULL, 'Urology',            3, 'Pain when passing urine is commonly assessed by a urologist.'),
('frequent_urination',        NULL, 'Urology',            2, 'Needing to pass urine often is commonly assessed by a urologist.'),
('frequent_urination',        NULL, 'Endocrinology',      2, 'Passing urine often, especially with thirst, can relate to blood sugar, which an endocrinologist assesses.'),
('blood_in_urine',            NULL, 'Urology',            3, 'Blood in the urine should be assessed by a urologist.'),
-- Hormones and metabolism
('excessive_thirst',          NULL, 'Endocrinology',      3, 'Unusual thirst is commonly assessed by an endocrinologist.'),
('heat_cold_intolerance',     NULL, 'Endocrinology',      3, 'Feeling unusually hot or cold can relate to the thyroid, which an endocrinologist assesses.'),
-- Existing conditions reported in the questionnaire (history_*)
('history_diabetes',          NULL, 'Endocrinology',      2, 'You reported diabetes, which is usually managed with an endocrinologist.'),
('history_heart_disease',     NULL, 'Cardiology',         2, 'You reported a heart condition, which is usually followed up by a cardiologist.'),
('history_asthma',            NULL, 'Pulmonology',        2, 'You reported asthma, which is usually followed up by a pulmonologist.'),
('history_thyroid',           NULL, 'Endocrinology',      2, 'You reported a thyroid condition, which is usually managed with an endocrinologist.');

INSERT INTO symptom_specialty_rules (symptom_key, body_area, specialty_id, weight, explanation)
SELECT t.symptom_key, t.body_area, s.id, t.weight, t.explanation
  FROM tmp_rules t
  JOIN specialties s ON s.name = t.specialty
 WHERE NOT EXISTS (
   SELECT 1 FROM symptom_specialty_rules r
    WHERE r.symptom_key = t.symptom_key
      AND r.body_area <=> t.body_area
      AND r.specialty_id = s.id
 );

DROP TEMPORARY TABLE IF EXISTS tmp_rules;

-- =====================================================================
-- B. Vendors - fictional sample pharmacies (example.com is a reserved test domain)
-- =====================================================================
DROP TEMPORARY TABLE IF EXISTS tmp_vendors;
CREATE TEMPORARY TABLE tmp_vendors (
  name          VARCHAR(150) NOT NULL,
  contact_info  VARCHAR(255) NULL,
  website       VARCHAR(255) NULL,
  delivery_info VARCHAR(255) NULL
);

INSERT INTO tmp_vendors (name, contact_info, website, delivery_info) VALUES
('Sample Pharmacy North (demo)',   'Phone: 000-0000001 (sample)', 'https://example.com/sample-pharmacy-north',   'Sample data: home delivery within the city'),
('Sample Pharmacy Central (demo)', 'Phone: 000-0000002 (sample)', 'https://example.com/sample-pharmacy-central', 'Sample data: free delivery above a minimum order'),
('Sample Online Chemist (demo)',   'Email: orders@example.com (sample)', 'https://example.com/sample-online-chemist', 'Sample data: delivery in 2-3 working days'),
('Sample Pharmacy South (demo)',   'Phone: 000-0000004 (sample)', NULL,                                          'Sample data: in-store pickup only');

INSERT INTO vendors (name, contact_info, website, delivery_info)
SELECT t.name, t.contact_info, t.website, t.delivery_info
  FROM tmp_vendors t
 WHERE NOT EXISTS (SELECT 1 FROM vendors v WHERE v.name = t.name);

DROP TEMPORARY TABLE IF EXISTS tmp_vendors;

-- =====================================================================
-- C. Medicines - sample catalogue
--    code is only used inside this file to link prices to medicines.
--    Products are "equivalent" (comparable) when generic_name, strength,
--    dosage_form and pack_size all match (FR-P2). The data deliberately includes:
--      * the same product from two brands  (PARA-A-500-20 / PARA-B-500-20, OME-A / OME-B)
--      * the same brand in a different pack (PARA-A-500-100) -> not compared, unit price shown
--      * a different form of the same ingredient (PARA-C-SYRUP)
--      * a product with no strength (ORS)
--      * prescription-required products
-- =====================================================================
DROP TEMPORARY TABLE IF EXISTS tmp_medicines;
CREATE TEMPORARY TABLE tmp_medicines (
  code                  VARCHAR(40)  NOT NULL PRIMARY KEY,
  generic_name          VARCHAR(150) NOT NULL,
  brand_name            VARCHAR(150) NULL,
  category              VARCHAR(100) NULL,
  strength              VARCHAR(50)  NULL,
  dosage_form           VARCHAR(50)  NULL,
  pack_size             VARCHAR(50)  NULL,
  pack_quantity         SMALLINT UNSIGNED NULL,
  manufacturer          VARCHAR(150) NULL,
  prescription_required TINYINT(1) NOT NULL
);

INSERT INTO tmp_medicines
 (code, generic_name, brand_name, category, strength, dosage_form, pack_size, pack_quantity, manufacturer, prescription_required) VALUES
('PARA-A-500-20',  'Paracetamol',            'Sample Brand A', 'Pain relief / fever',      '500 mg',       'Tablet',  '20 tablets',     20,  'Sample Manufacturer 1', 0),
('PARA-B-500-20',  'Paracetamol',            'Sample Brand B', 'Pain relief / fever',      '500 mg',       'Tablet',  '20 tablets',     20,  'Sample Manufacturer 2', 0),
('PARA-A-500-100', 'Paracetamol',            'Sample Brand A', 'Pain relief / fever',      '500 mg',       'Tablet',  '100 tablets',    100, 'Sample Manufacturer 1', 0),
('PARA-C-SYRUP',   'Paracetamol',            'Sample Brand C', 'Pain relief / fever',      '120 mg/5 ml',  'Syrup',   '60 ml bottle',   60,  'Sample Manufacturer 3', 0),
('IBU-A-400-20',   'Ibuprofen',              'Sample Brand A', 'Pain relief / anti-inflammatory', '400 mg', 'Tablet', '20 tablets',     20,  'Sample Manufacturer 1', 0),
('CET-B-10-10',    'Cetirizine',             'Sample Brand B', 'Allergy (antihistamine)',  '10 mg',        'Tablet',  '10 tablets',     10,  'Sample Manufacturer 2', 0),
('LOR-C-10-10',    'Loratadine',             'Sample Brand C', 'Allergy (antihistamine)',  '10 mg',        'Tablet',  '10 tablets',     10,  'Sample Manufacturer 3', 0),
('OME-A-20-14',    'Omeprazole',             'Sample Brand A', 'Acid reflux / stomach',    '20 mg',        'Capsule', '14 capsules',    14,  'Sample Manufacturer 1', 1),
('OME-B-20-14',    'Omeprazole',             'Sample Brand B', 'Acid reflux / stomach',    '20 mg',        'Capsule', '14 capsules',    14,  'Sample Manufacturer 2', 1),
('AMOX-A-500-20',  'Amoxicillin',            'Sample Brand A', 'Antibiotic',               '500 mg',       'Capsule', '20 capsules',    20,  'Sample Manufacturer 1', 1),
('MET-B-500-30',   'Metformin',              'Sample Brand B', 'Diabetes',                 '500 mg',       'Tablet',  '30 tablets',     30,  'Sample Manufacturer 2', 1),
('AML-C-5-30',     'Amlodipine',             'Sample Brand C', 'Blood pressure',           '5 mg',         'Tablet',  '30 tablets',     30,  'Sample Manufacturer 3', 1),
('ORS-A-10',       'Oral Rehydration Salts', 'Sample Brand A', 'Rehydration',              NULL,           'Sachet',  '10 sachets',     10,  'Sample Manufacturer 1', 0),
('SAL-B-INH',      'Salbutamol',             'Sample Brand B', 'Asthma / breathing',       '100 mcg/dose', 'Inhaler', '200 doses',      200, 'Sample Manufacturer 2', 1);

INSERT INTO medicines
 (generic_name, brand_name, category, strength, dosage_form, pack_size, pack_quantity, manufacturer, prescription_required)
SELECT t.generic_name, t.brand_name, t.category, t.strength, t.dosage_form, t.pack_size, t.pack_quantity, t.manufacturer, t.prescription_required
  FROM tmp_medicines t
 WHERE NOT EXISTS (
   SELECT 1 FROM medicines m
    WHERE m.generic_name = t.generic_name
      AND m.brand_name  <=> t.brand_name
      AND m.strength    <=> t.strength
      AND m.dosage_form <=> t.dosage_form
      AND m.pack_size   <=> t.pack_size
 );

-- =====================================================================
-- D. Medicine prices - INVENTED sample prices (Pakistani rupees), for testing only.
--    days_old sets last_updated relative to the day you run this script, so the
--    "possibly outdated" marker can be tested (120 days old > default 30-day threshold).
--    listed_price NULL = "price unavailable". delivery_charge NULL = not provided.
-- =====================================================================
DROP TEMPORARY TABLE IF EXISTS tmp_prices;
CREATE TEMPORARY TABLE tmp_prices (
  medicine_code   VARCHAR(40)  NOT NULL,
  vendor_name     VARCHAR(150) NOT NULL,
  listed_price    DECIMAL(10,2) NULL,
  availability    VARCHAR(20)  NOT NULL,
  delivery_charge DECIMAL(10,2) NULL,
  days_old        SMALLINT UNSIGNED NOT NULL
);

INSERT INTO tmp_prices (medicine_code, vendor_name, listed_price, availability, delivery_charge, days_old) VALUES
('PARA-A-500-20',  'Sample Pharmacy North (demo)',    60.00, 'in_stock',     100.00,   3),
('PARA-A-500-20',  'Sample Pharmacy Central (demo)',  55.00, 'in_stock',       NULL,   5),
('PARA-A-500-20',  'Sample Online Chemist (demo)',    58.00, 'out_of_stock', 150.00,   2),
('PARA-A-500-20',  'Sample Pharmacy South (demo)',     NULL, 'unknown',        NULL,  10),
('PARA-B-500-20',  'Sample Pharmacy North (demo)',    70.00, 'in_stock',     100.00,   3),
('PARA-B-500-20',  'Sample Pharmacy Central (demo)',  65.00, 'in_stock',       NULL, 120),
('PARA-A-500-100', 'Sample Pharmacy North (demo)',   260.00, 'in_stock',     100.00,   3),
('PARA-A-500-100', 'Sample Online Chemist (demo)',   250.00, 'in_stock',     150.00,   4),
('PARA-C-SYRUP',   'Sample Pharmacy Central (demo)',  95.00, 'in_stock',       NULL,   6),
('PARA-C-SYRUP',   'Sample Pharmacy South (demo)',    90.00, 'in_stock',       NULL,   8),
('IBU-A-400-20',   'Sample Pharmacy North (demo)',    85.00, 'in_stock',     100.00,   3),
('IBU-A-400-20',   'Sample Pharmacy Central (demo)',  80.00, 'in_stock',       NULL,   5),
('IBU-A-400-20',   'Sample Online Chemist (demo)',    88.00, 'in_stock',     150.00,   2),
('CET-B-10-10',    'Sample Pharmacy North (demo)',    45.00, 'in_stock',     100.00,   3),
('CET-B-10-10',    'Sample Online Chemist (demo)',    40.00, 'in_stock',     150.00,   2),
('CET-B-10-10',    'Sample Pharmacy South (demo)',    42.00, 'in_stock',       NULL, 120),
('LOR-C-10-10',    'Sample Pharmacy Central (demo)',  60.00, 'in_stock',       NULL,   5),
('LOR-C-10-10',    'Sample Pharmacy South (demo)',    55.00, 'unknown',        NULL,   8),
('OME-A-20-14',    'Sample Pharmacy North (demo)',   150.00, 'in_stock',     100.00,   3),
('OME-A-20-14',    'Sample Pharmacy Central (demo)', 145.00, 'in_stock',       NULL,   5),
('OME-A-20-14',    'Sample Online Chemist (demo)',   155.00, 'in_stock',     150.00,   2),
('OME-B-20-14',    'Sample Pharmacy North (demo)',   140.00, 'in_stock',     100.00,   3),
('OME-B-20-14',    'Sample Pharmacy South (demo)',   138.00, 'out_of_stock',   NULL,   8),
('AMOX-A-500-20',  'Sample Pharmacy North (demo)',   220.00, 'in_stock',     100.00,   3),
('AMOX-A-500-20',  'Sample Pharmacy Central (demo)', 210.00, 'in_stock',       NULL,   5),
('AMOX-A-500-20',  'Sample Online Chemist (demo)',   215.00, 'in_stock',     150.00,   2),
('MET-B-500-30',   'Sample Pharmacy Central (demo)', 120.00, 'in_stock',       NULL,   5),
('MET-B-500-30',   'Sample Online Chemist (demo)',   118.00, 'in_stock',     150.00,   2),
('AML-C-5-30',     'Sample Pharmacy North (demo)',   180.00, 'in_stock',     100.00,   3),
('AML-C-5-30',     'Sample Pharmacy South (demo)',   175.00, 'in_stock',       NULL,   8),
('ORS-A-10',       'Sample Pharmacy North (demo)',   150.00, 'in_stock',     100.00,   3),
('ORS-A-10',       'Sample Pharmacy Central (demo)', 140.00, 'in_stock',       NULL,   5),
('ORS-A-10',       'Sample Online Chemist (demo)',   145.00, 'in_stock',     150.00,   2),
('SAL-B-INH',      'Sample Pharmacy Central (demo)', 450.00, 'in_stock',       NULL,   5),
('SAL-B-INH',      'Sample Online Chemist (demo)',   440.00, 'out_of_stock', 150.00,   2);

INSERT INTO medicine_prices
 (medicine_id, vendor_id, listed_price, availability, delivery_charge, data_source, last_updated)
SELECT m.id, v.id, p.listed_price, p.availability, p.delivery_charge, 'sample_data',
       DATE_SUB(CURDATE(), INTERVAL p.days_old DAY)
  FROM tmp_prices p
  JOIN tmp_medicines t ON t.code = p.medicine_code
  JOIN medicines m
    ON m.generic_name = t.generic_name
   AND m.brand_name  <=> t.brand_name
   AND m.strength    <=> t.strength
   AND m.dosage_form <=> t.dosage_form
   AND m.pack_size   <=> t.pack_size
  JOIN vendors v ON v.name = p.vendor_name
 WHERE NOT EXISTS (
   SELECT 1 FROM medicine_prices mp WHERE mp.medicine_id = m.id AND mp.vendor_id = v.id
 );

DROP TEMPORARY TABLE IF EXISTS tmp_prices;
DROP TEMPORARY TABLE IF EXISTS tmp_medicines;

-- Summary (first run and every re-run should show the same numbers if nothing else was added)
SELECT
  (SELECT COUNT(*) FROM symptom_specialty_rules) AS rules_expect_81,
  (SELECT COUNT(*) FROM vendors)                 AS vendors_expect_4,
  (SELECT COUNT(*) FROM medicines)               AS medicines_expect_14,
  (SELECT COUNT(*) FROM medicine_prices)         AS prices_expect_35;
