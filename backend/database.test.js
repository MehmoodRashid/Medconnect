// Run: npm test   (Node's built-in test runner; no database needed)
// Static checks for the Stage 2 migration and seed files. These catch typos and unsafe
// statements before you run anything on MySQL. They do NOT replace running the SQL
// on your database - see docs/stage2-step1.md for that.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const DB_DIR = path.join(__dirname, '..', 'database');
const read = (f) => fs.readFileSync(path.join(DB_DIR, f), 'utf8');
const schemaSql = read('schema.sql');
const seedSql = read('seed.sql');
const migrationSql = read('migrations/001_stage2.sql');
const stage2Sql = read('seed_stage2.sql');

// Remove "-- comment" text that is outside string literals.
function stripComments(sql) {
  let out = '';
  let inStr = false;
  for (let i = 0; i < sql.length; i++) {
    const c = sql[i];
    if (inStr) {
      out += c;
      if (c === "'" && sql[i + 1] === "'") { out += sql[++i]; continue; }
      if (c === "'") inStr = false;
      continue;
    }
    if (c === "'") { inStr = true; out += c; continue; }
    if (c === '-' && sql[i + 1] === '-') { while (i < sql.length && sql[i] !== '\n') i++; out += '\n'; continue; }
    out += c;
  }
  return out;
}

// Parse "(a, 'b', NULL, 3), (...)" into arrays of JS values.
function parseTuples(text) {
  const rows = [];
  let i = 0;
  const skipWs = () => { while (i < text.length && /[\s,]/.test(text[i])) i++; };
  while (true) {
    skipWs();
    if (i >= text.length || text[i] === ';') break;
    assert.strictEqual(text[i], '(', `expected "(" near: ${text.slice(i, i + 40)}`);
    i++;
    const row = [];
    while (true) {
      while (/\s/.test(text[i])) i++;
      if (text[i] === "'") {
        let s = '';
        i++;
        while (true) {
          assert.ok(i < text.length, 'unterminated string');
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
        assert.ok(tok.toUpperCase() === 'NULL' || !Number.isNaN(Number(tok)), `bad token "${tok}"`);
      }
      while (/\s/.test(text[i])) i++;
      if (text[i] === ',') { i++; continue; }
      assert.strictEqual(text[i], ')');
      i++;
      break;
    }
    rows.push(row);
  }
  return rows;
}

function valuesOf(sql, tmpTable) {
  const clean = stripComments(sql);
  const re = new RegExp(`INSERT INTO ${tmpTable}\\b[^;]*?VALUES([\\s\\S]*?\\))\\s*;`);
  const m = clean.match(re);
  assert.ok(m, `no VALUES block for ${tmpTable}`);
  return parseTuples(m[1] + ';');
}

// Columns per table from schema.sql (CREATE TABLE blocks).
function schemaColumns() {
  const tables = {};
  const re = /CREATE TABLE IF NOT EXISTS (\w+) \(([\s\S]*?)\) ENGINE=InnoDB;/g;
  let m;
  while ((m = re.exec(stripComments(schemaSql)))) {
    tables[m[1]] = new Set();
    for (const line of m[2].split('\n')) {
      const c = line.trim().match(/^(\w+)\s+(INT|VARCHAR|TEXT|DATE|TIME|TIMESTAMP|TINYINT|ENUM|JSON|DECIMAL|SMALLINT)/i);
      if (c) tables[m[1]].add(c[1]);
    }
  }
  return tables;
}

const specialtyNames = new Set(parseTuples(stripComments(seedSql).match(/VALUES([\s\S]*?\))\s*;/)[1] + ';').map((r) => r[0]));

// ------------------------------------------------------------------ safety

test('migration and seed files contain no destructive statements', () => {
  for (const [name, sql] of [['001_stage2.sql', migrationSql], ['seed_stage2.sql', stage2Sql]]) {
    const s = stripComments(sql).toUpperCase();
    for (const bad of [/\bDROP\s+TABLE\b/, /\bDROP\s+DATABASE\b/, /\bTRUNCATE\b/, /\bDELETE\s+FROM\b/, /\bUPDATE\s+\w+\s+SET\b/, /\bDROP\s+COLUMN\b/, /\bREPLACE\s+INTO\b/]) {
      assert.ok(!bad.test(s), `${name} contains ${bad}`);
    }
  }
});

test('seed file only drops its own TEMPORARY tables', () => {
  const drops = stripComments(stage2Sql).match(/DROP\s+\w+(\s+\w+)*?\s+IF EXISTS\s+\w+/gi) || [];
  for (const d of drops) assert.match(d, /^DROP TEMPORARY TABLE IF EXISTS tmp_\w+$/i, d);
});

test('every helper procedure created by the migration is dropped again', () => {
  const s = stripComments(migrationSql);
  const created = [...s.matchAll(/CREATE PROCEDURE (\w+)/g)].map((m) => m[1]);
  assert.ok(created.length >= 3);
  for (const p of created) {
    const drops = s.match(new RegExp(`DROP PROCEDURE IF EXISTS ${p};`, 'g')) || [];
    assert.ok(drops.length >= 2, `${p} should be dropped before creation and at the end`);
  }
  assert.match(s, /DELIMITER ;/, 'delimiter must be reset');
});

test('migration only adds columns that are new, to real tables, after real columns', () => {
  const cols = schemaColumns();
  assert.strictEqual(Object.keys(cols).length, 15, 'schema.sql should define 15 tables');
  const calls = [...stripComments(migrationSql).matchAll(/CALL mc_add_column\('(\w+)',\s*'(\w+)',\s*'([^']*)'\);/g)];
  assert.strictEqual(calls.length, 11);
  const added = {};
  for (const [, table, column, def] of calls) {
    assert.ok(cols[table], `unknown table ${table}`);
    assert.ok(!cols[table].has(column), `${table}.${column} already exists in schema.sql`);
    const after = def.match(/AFTER (\w+)/);
    if (after) {
      const known = cols[table].has(after[1]) || (added[table] || []).includes(after[1]);
      assert.ok(known, `${table}: AFTER ${after[1]} refers to a missing column`);
    }
    (added[table] = added[table] || []).push(column);
  }
});

test('new foreign keys reference existing tables and have unique names', () => {
  const cols = schemaColumns();
  const fks = [...stripComments(migrationSql).matchAll(/CALL mc_add_foreign_key\('(\w+)',\s*'(\w+)',\s*'FOREIGN KEY \((\w+)\) REFERENCES (\w+)\((\w+)\)[^']*'\);/g)];
  assert.strictEqual(fks.length, 4);
  const existingNames = new Set([...schemaSql.matchAll(/CONSTRAINT (\w+)/g)].map((m) => m[1]));
  for (const [, table, name, , refTable, refCol] of fks) {
    assert.ok(cols[table] && cols[refTable], `${table} -> ${refTable}`);
    assert.ok(cols[refTable].has(refCol));
    assert.ok(!existingNames.has(name), `constraint name ${name} already used`);
  }
});

test('verification_status keeps existing values first (safe ENUM extension)', () => {
  assert.match(schemaSql, /verification_status ENUM\('unverified','demo'\)/);
  assert.match(migrationSql, /ENUM\('unverified','demo','verified','rejected'\) NOT NULL DEFAULT 'unverified'/);
});

// ------------------------------------------------------------------ rules

const rules = valuesOf(stage2Sql, 'tmp_rules');

test('rules use known specialties, valid weights and short explanations', () => {
  assert.ok(rules.length > 0);
  for (const [key, area, specialty, weight, explanation] of rules) {
    assert.match(key, /^[a-z][a-z_]*$/, key);
    assert.ok(specialtyNames.has(specialty), `unknown specialty ${specialty}`);
    assert.ok([1, 2, 3].includes(weight), `${key} weight ${weight}`);
    assert.ok(explanation.length > 10 && explanation.length <= 255, `${key} explanation length`);
    assert.ok(area === null || key === 'pain', `body_area only used with pain (${key})`);
  }
});

test('no duplicate rules and every specialty is reachable', () => {
  const seen = new Set();
  for (const [key, area, specialty] of rules) {
    const k = `${key}|${area}|${specialty}`;
    assert.ok(!seen.has(k), `duplicate rule ${k}`);
    seen.add(k);
  }
  for (const s of specialtyNames) assert.ok(rules.some((r) => r[2] === s), `no rule leads to ${s}`);
});

// ------------------------------------------------------------------ catalogue

const vendors = valuesOf(stage2Sql, 'tmp_vendors');
const medicines = valuesOf(stage2Sql, 'tmp_medicines');
const prices = valuesOf(stage2Sql, 'tmp_prices');

test('vendors are unique, fictional and use the reserved example.com domain', () => {
  const names = vendors.map((v) => v[0]);
  assert.strictEqual(new Set(names).size, names.length);
  for (const [name, , website] of vendors) {
    assert.match(name, /\((demo)\)$/);
    assert.ok(website === null || website.startsWith('https://example.com/'), website);
  }
});

test('medicines have unique codes and unique natural keys', () => {
  const codes = new Set();
  const keys = new Set();
  for (const [code, generic, brand, , strength, form, pack, qty, , rx] of medicines) {
    assert.ok(!codes.has(code), code); codes.add(code);
    const k = [generic, brand, strength, form, pack].join('|');
    assert.ok(!keys.has(k), `duplicate medicine ${k}`); keys.add(k);
    assert.ok(qty === null || (Number.isInteger(qty) && qty > 0), `${code} pack_quantity`);
    assert.ok(rx === 0 || rx === 1);
    assert.match(brand, /^Sample Brand/, 'brands must be placeholders');
  }
});

test('prices reference known medicines/vendors and cover the comparison edge cases', () => {
  const codes = new Set(medicines.map((m) => m[0]));
  const vendorNames = new Set(vendors.map((v) => v[0]));
  const pairs = new Set();
  for (const [code, vendor, price, availability, delivery, daysOld] of prices) {
    assert.ok(codes.has(code), `unknown medicine code ${code}`);
    assert.ok(vendorNames.has(vendor), `unknown vendor ${vendor}`);
    assert.ok(!pairs.has(`${code}|${vendor}`), `duplicate price ${code}/${vendor}`); pairs.add(`${code}|${vendor}`);
    assert.ok(['in_stock', 'out_of_stock', 'unknown'].includes(availability), availability);
    assert.ok(price === null || price >= 0);
    assert.ok(delivery === null || delivery >= 0);
    assert.ok(Number.isInteger(daysOld) && daysOld >= 0 && daysOld < 3650);
  }
  assert.ok(prices.some((p) => p[2] === null), 'needs a missing price');
  assert.ok(prices.some((p) => p[5] > 30), 'needs an outdated price');
  assert.ok(prices.some((p) => p[3] === 'out_of_stock'), 'needs an out-of-stock entry');
  // At least one product sold under two brands with identical ingredient/strength/form/pack
  const groups = {};
  for (const m of medicines) (groups[[m[1], m[4], m[5], m[6]].join('|')] ||= new Set()).add(m[2]);
  assert.ok(Object.values(groups).some((b) => b.size >= 2), 'needs an equivalent multi-brand product');
});

test('summary "expect" numbers match the data in the file', () => {
  const expect = (label) => Number(stage2Sql.match(new RegExp(`${label}_expect_(\\d+)`))[1]);
  assert.strictEqual(expect('rules'), rules.length);
  assert.strictEqual(expect('vendors'), vendors.length);
  assert.strictEqual(expect('medicines'), medicines.length);
  assert.strictEqual(expect('prices'), prices.length);
});
