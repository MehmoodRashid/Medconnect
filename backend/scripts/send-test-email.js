// Run: npm run mail:test -- you@example.com
// Checks the SMTP settings in backend/.env and sends ONE test email (no login code) to the address
// given. This is the only way to confirm that email delivery really works. Secrets are never printed.
const env = require('../src/config/env');
const mail = require('../src/services/mailService');

const to = process.argv[2];
(async () => {
  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(to)) {
    console.error('Usage: npm run mail:test -- you@example.com');
    process.exit(1);
  }
  console.log(`Sender (MAIL_FROM): ${env.mail.from}`);
  console.log(`SMTP: ${env.mail.host || '(SMTP_HOST not set)'}:${env.mail.port}  STARTTLS=${env.mail.startTls}  SSL=${env.mail.secure}  user=${env.mail.username || '(none)'}  password=${env.mail.password ? '(set)' : '(NOT set)'}`);
  try {
    await mail.verifyConnection();
    console.log('1/2 Connected and logged in to the SMTP server.');
    const r = await mail.sendMail({
      to,
      subject: 'MedConnect test email',
      text: 'This is a test email from your MedConnect backend. If you received it, sign-up and login codes can be delivered.',
    });
    console.log(`2/2 Test email accepted by the server (message id ${r.messageId}). Check the inbox (and spam folder) of ${to}.`);
    process.exit(0);
  } catch (err) {
    console.error(`FAILED: ${err.code || ''} ${err.message}`);
    if (/535|auth/i.test(String(err.message))) {
      console.error('Hint: the server refused the username/password. For Microsoft 365, SMTP AUTH must be enabled for this mailbox by the university, and accounts with MFA usually need an app password.');
    }
    process.exit(1);
  }
})();
