// Test helper: reads the real rules and specialties from the SQL seed files, in the same
// shape the database query returns, so unit tests run against the actual rule data.
const fs = require('node:fs');
const path = require('node:path');

const DB_DIR = path.join(__dirname, '..', '..', 'database');

function parseTuples(text) {
  const rows = [];
  let i = 0;
  while (i < text.length) {
    while (i < text.length && /[\s,]/.test(text[i])) i++;
    if (text[i] !== '(') break;
    i++;
    const row = [];
    for (;;) {
      while (/\s/.test(text[i])) i++;
      if (text[i] === "'") {
        let s = '';
        i++;
        for (;;) {
          if (text[i] === "'" && text[i + 1] === "'") { s += "'"; i += 2; continue; }
          if (text[i] === "'") { i++; break; }
          s += text[i++];
        }
        row.push(s);
      } else {
        let tok = '';
        while (i < text.length && !/[,)]/.test(text[i])) tok += text[i++];
        tok = tok.trim();
        row.push(tok.toUpperCase() === 'NULL' ? null : Number(tok));
      }
      while (/\s/.test(text[i])) i++;
      if (text[i] === ',') { i++; continue; }
      i++; // ')'
      break;
    }
    rows.push(row);
  }
  return rows;
}

const withoutComments = (sql) => sql.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');

function loadSpecialties() {
  const sql = withoutComments(fs.readFileSync(path.join(DB_DIR, 'seed.sql'), 'utf8'));
  const block = sql.match(/INSERT IGNORE INTO specialties[^;]*?VALUES([\s\S]*?\))\s*;/)[1];
  return parseTuples(block).map(([name, description], idx) => ({ id: idx + 1, name, description }));
}

function loadRules() {
  const specialties = loadSpecialties();
  const byName = new Map(specialties.map((s) => [s.name, s]));
  const sql = withoutComments(fs.readFileSync(path.join(DB_DIR, 'seed_stage2.sql'), 'utf8'));
  const block = sql.match(/INSERT INTO tmp_rules[^;]*?VALUES([\s\S]*?\))\s*;/)[1];
  return parseTuples(block).map(([symptomKey, bodyArea, specialty, weight, explanation]) => ({
    symptomKey, bodyArea, specialtyId: byName.get(specialty).id, specialtyName: specialty,
    specialtyDescription: byName.get(specialty).description, weight, explanation,
  }));
}

module.exports = { loadRules, loadSpecialties };
