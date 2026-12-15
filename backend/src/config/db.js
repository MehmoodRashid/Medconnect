// One shared MySQL connection pool. All queries use "?" placeholders (parameterized),
// so user input is never pasted into SQL text.
const mysql = require('mysql2/promise');
const env = require('./env');

const pool = mysql.createPool({
  ...env.db,
  waitForConnections: true,
  connectionLimit: 10,
  dateStrings: true, // return DATE columns as 'YYYY-MM-DD' strings, avoiding timezone shifts
});

module.exports = pool;
