// Run: npm run demo-emails -- you@gmail.com          (or: npm run demo-emails -- --revert)
//
// Login and sign-up now need a code that is sent by email, and the demo / smoke-test accounts use
// "@medconnect.test" addresses that cannot receive email. This script points them at "plus"
// aliases of an inbox you own, e.g.
//   demo.patient@medconnect.test  ->  you+demo.patient@gmail.com
// Gmail and Outlook deliver "you+anything@..." to your normal inbox, so one inbox receives all.
// Only demo.* and api.smoke.* accounts ending in @medconnect.test change (the same set --revert
// restores); only their email address changes (passwords, profiles,
// appointments etc. are untouched). --revert changes them back.
const pool = require('../src/config/db');

const arg = process.argv[2];
(async () => {
  try {
    if (arg === '--revert') {
      const [rows] = await pool.query("SELECT id, email FROM users WHERE email LIKE '%+%@%' ");
      let n = 0;
      for (const r of rows) {
        const m = /^[^+@]+\+((?:demo|api\.smoke)[^@]*)@/i.exec(r.email);
        if (!m) continue;
        const back = `${m[1]}@medconnect.test`;
        const [[clash]] = await pool.query('SELECT id FROM users WHERE email = ?', [back]);
        if (clash) { console.log(`skip ${r.email} (${back} already exists)`); continue; }
        await pool.query('UPDATE users SET email = ? WHERE id = ?', [back, r.id]);
        console.log(`${r.email}  ->  ${back}`);
        n++;
      }
      console.log(`Done: ${n} account(s) changed back.`);
      process.exit(0);
    }
    if (!arg || !/^[^\s@+]+@[^\s@]+\.[^\s@]{2,}$/.test(arg)) {
      console.error('Usage: npm run demo-emails -- you@gmail.com   (an inbox you own, without "+")');
      process.exit(1);
    }
    const [user, domain] = arg.toLowerCase().split('@');
    const [all] = await pool.query("SELECT id, email FROM users WHERE email LIKE '%@medconnect.test' ORDER BY id");
    const rows = all.filter((r) => /^(demo|api\.smoke)[^@]*@medconnect\.test$/i.test(r.email));
    let n = 0;
    for (const r of rows) {
      const local = r.email.split('@')[0];
      const alias = `${user}+${local}@${domain}`;
      const [[clash]] = await pool.query('SELECT id FROM users WHERE email = ?', [alias]);
      if (clash) { console.log(`skip ${r.email} (${alias} already exists)`); continue; }
      await pool.query('UPDATE users SET email = ? WHERE id = ?', [alias, r.id]);
      console.log(`${r.email}  ->  ${alias}`);
      n++;
    }
    console.log(`Done: ${n} account(s) now receive their codes at ${arg}.`);
    console.log(`For the smoke tests use:  $env:DEMO_EMAIL_BASE="${arg}"`);
    process.exit(0);
  } catch (err) {
    console.error('Failed:', err.code || err.message);
    process.exit(1);
  }
})();
