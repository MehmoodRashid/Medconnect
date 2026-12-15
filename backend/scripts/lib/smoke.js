// Shared helpers for the smoke scripts (npm run smoke:api | smoke:doctor | smoke:roles).
//
// Logging in now needs the 6-digit code that is EMAILED to the account. By default the script
// asks you to type each code. Point the demo and test accounts at your own inbox first:
//   npm run demo-emails -- you@gmail.com        (demo.patient@medconnect.test -> you+demo.patient@gmail.com)
//   $env:DEMO_EMAIL_BASE="you@gmail.com"; npm run smoke:api
// Gmail/Outlook deliver "you+anything@..." to your normal inbox.
//
// SMOKE_OTP_DIR is only for automated test environments that capture outgoing mail into a folder
// (the app itself never writes codes to disk).
const fs = require('fs');
const path = require('path');
const readline = require('readline');

const BASE = process.env.API_BASE || 'http://localhost:5000/api';
const DEMO_PASSWORD = 'Demo@12345';

// demoEmail('demo.patient') -> demo.patient@medconnect.test, or you+demo.patient@gmail.com
function demoEmail(local) {
  const base = process.env.DEMO_EMAIL_BASE;
  if (!base) return `${local}@medconnect.test`;
  const [user, domain] = base.split('@');
  return `${user}+${local}@${domain}`.toLowerCase();
}

let failures = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail !== '' ? `  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 300)}` : ''}`);
};
const failed = () => failures;
const fail = () => { failures++; };

let rl = null;
function ask(question) {
  if (!rl) rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => rl.question(question, (a) => resolve(a.trim())));
}
function closePrompt() { if (rl) rl.close(); }

// Reads the newest captured email for this address (test environments only).
function codeFromDir(email, after) {
  const dir = process.env.SMOKE_OTP_DIR;
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => path.join(dir, f));
  const mails = files.map((f) => JSON.parse(fs.readFileSync(f, 'utf8')))
    .filter((m) => String(m.to).toLowerCase() === email.toLowerCase() && m.time >= after)
    .sort((a, b) => b.time - a.time);
  const m = mails[0] && /\b(\d{6})\b/.exec(mails[0].text);
  return m ? m[1] : null;
}

async function getOtp(email, sentAfter) {
  if (process.env.SMOKE_OTP_DIR) {
    for (let i = 0; i < 20; i++) {
      const c = codeFromDir(email, sentAfter);
      if (c) return c;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error(`no captured email for ${email}`);
  }
  return ask(`  Enter the 6-digit code emailed to ${email}: `);
}

// Cookie-aware client. Keeps both session cookies (access + refresh) like a browser.
function client(initialCookies = {}) {
  const jar = { ...initialCookies };
  const call = async (p, { method = 'GET', body } = {}) => {
    const cookie = Object.entries(jar).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(`${BASE}${p}`, {
      method,
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [res.headers.get('set-cookie')].filter(Boolean);
    for (const line of set) {
      for (const part of String(line).split(/,(?=\s*medconnect_)/)) {
        const [kv, ...attrs] = part.trim().split(';');
        const [k, ...v] = kv.split('=');
        const expired = attrs.some((a) => /max-age=0/i.test(a.trim()));
        jar[k.trim()] = expired ? '' : v.join('=');
      }
    }
    const text = await res.text();
    let data = {};
    try { data = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, data, text };
  };
  call.jar = jar;
  // Completes a challenge ({ challengeId }) with the emailed code. Returns the verify response.
  call.completeOtp = async (email, challenge, sentAfter) => {
    const code = await getOtp(email, sentAfter);
    return call('/auth/otp/verify', { method: 'POST', body: { challengeId: challenge.challengeId, code } });
  };
  // Full login: password step + emailed code. Returns { status, data } of the final step.
  // Kept in a local name so registerOrLogin still works when a script wraps call.login.
  const fullLogin = async (email, password = DEMO_PASSWORD) => {
    const t = Date.now();
    const r = await call('/auth/login', { method: 'POST', body: { email, password } });
    if (r.status !== 200 || !r.data.otpRequired) return r;
    return call.completeOtp(email, r.data, t - 1000);
  };
  // Sign-up + verification code. Existing account -> log in (tries passwords in order).
  call.login = fullLogin;
  call.registerOrLogin = async (pathName, body, olderPasswords = []) => {
    const t = Date.now();
    const r = await call(pathName, { method: 'POST', body });
    if (r.status === 201 && r.data.otpRequired) {
      const v = await call.completeOtp(body.email, r.data, t - 1000);
      return { ...v, created: true };
    }
    if (r.status !== 409) return r;
    for (const pw of [body.password, ...olderPasswords]) {
      const l = await fullLogin(body.email, pw);
      if (l.status === 200) return l;
    }
    return { status: 401, data: {} };
  };
  return call;
}

module.exports = { BASE, DEMO_PASSWORD, demoEmail, client, check, failed, fail, closePrompt, getOtp };
