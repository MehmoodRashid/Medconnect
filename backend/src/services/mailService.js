// Outgoing email through SMTP (nodemailer). Sender: MAIL_FROM (bscs2380227@szabist.pk);
// recipient: each user's own registered email. Settings come from .env (see config/env.js).
// There is deliberately no console/file "delivery": codes only ever leave by real email.
const env = require('../config/env');

let transporter = null;

function getTransporter() {
  if (!env.mail.configured) {
    const err = new Error('Email delivery is not configured on the server (SMTP settings missing).');
    err.code = 'MAIL_NOT_CONFIGURED';
    throw err;
  }
  if (!transporter) {
    const nodemailer = require('nodemailer'); // loaded on first use
    transporter = nodemailer.createTransport({
      host: env.mail.host,
      port: env.mail.port,
      secure: env.mail.secure,                       // true only for port 465
      requireTLS: env.mail.startTls && !env.mail.secure, // STARTTLS on 587: refuse to send unencrypted
      auth: env.mail.auth ? { user: env.mail.username, pass: env.mail.password } : undefined,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 20000,
    });
  }
  return transporter;
}

async function sendMail({ to, subject, text, html }) {
  const info = await getTransporter().sendMail({
    from: { name: env.mail.fromName, address: env.mail.from },
    to,
    subject,
    text,
    html,
  });
  return { messageId: info && info.messageId };
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function otpEmail({ name, code, purpose, minutes }) {
  const action = purpose === 'register' ? 'verify your email address' : 'finish logging in';
  const subject = purpose === 'register' ? 'Verify your MedConnect account' : 'Your MedConnect login code';
  const greeting = name ? `Hello ${name},` : 'Hello,';
  const text = [
    greeting,
    '',
    `Your MedConnect code to ${action} is: ${code}`,
    '',
    `It expires in ${minutes} minutes and can be used once.`,
    'If you did not try to sign in or register, ignore this email and consider changing your password.',
    'MedConnect staff will never ask you for this code.',
    '',
    'MedConnect',
  ].join('\n');
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;color:#1d2b32;max-width:480px">
  <p>${escapeHtml(greeting)}</p>
  <p>Your MedConnect code to ${action} is:</p>
  <p style="font-size:28px;font-weight:bold;letter-spacing:6px;margin:16px 0">${code}</p>
  <p>It expires in ${minutes} minutes and can be used once.</p>
  <p style="color:#5d6f78;font-size:13px">If you did not try to sign in or register, ignore this email and consider changing your password.
  MedConnect staff will never ask you for this code.</p>
  <p>MedConnect</p></div>`;
  return { subject, text, html };
}

async function sendOtpEmail({ to, name, code, purpose, minutes }) {
  return sendMail({ to, ...otpEmail({ name, code, purpose, minutes }) });
}

// Used by "npm run mail:test" to check the SMTP settings.
async function verifyConnection() {
  return getTransporter().verify();
}

module.exports = { sendMail, sendOtpEmail, verifyConnection, otpEmail };
