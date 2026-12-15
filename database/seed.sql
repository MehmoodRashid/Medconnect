-- Reference data only. Demo users, doctors and slots are created by
-- backend/scripts/seed-demo.js because passwords must be hashed by the application.
-- Symptom-to-specialty rules are added in Stage 3 after the rule list is reviewed.
USE medconnect;

INSERT IGNORE INTO specialties (name, description) VALUES
 ('General Physician', 'First point of contact for general or unclear health concerns'),
 ('Cardiology',        'Heart and blood vessel conditions'),
 ('Neurology',         'Brain, nerves and nervous system'),
 ('Gastroenterology',  'Digestive system and liver'),
 ('Pulmonology',       'Lungs and breathing'),
 ('Orthopedics',       'Bones, joints and muscles'),
 ('Dermatology',       'Skin, hair and nails'),
 ('ENT',               'Ear, nose and throat'),
 ('Psychiatry',        'Mental health'),
 ('Gynecology',        'Women''s reproductive health'),
 ('Urology',           'Urinary tract and male reproductive health'),
 ('Endocrinology',     'Hormones, diabetes and metabolism');
