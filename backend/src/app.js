const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const env = require('./config/env');
const pool = require('./config/db');
const { notFound, errorHandler } = require('./middleware/errorHandler');

const app = express();
app.use(helmet());
if (env.corsOrigin) app.use(cors({ origin: env.corsOrigin, credentials: true }));
app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());

app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', database: 'connected' });
  } catch {
    res.status(503).json({ status: 'error', database: 'unreachable' });
  }
});

app.use('/api/auth', require('./routes/auth'));
app.use('/api/patients', require('./routes/patients'));
app.use('/api/questionnaire', require('./routes/questionnaire'));
app.use('/api/specialties', require('./routes/specialties'));
app.use('/api/doctor', require('./routes/doctor'));          // the logged-in doctor's own data
app.use('/api/doctors', require('./routes/doctors'));        // patient-facing doctor info (slots)
app.use('/api/appointments', require('./routes/appointments'));
app.use('/api/notifications', require('./routes/notifications'));
app.use('/api/support', require('./routes/support'));
app.use('/api/admin', require('./routes/admin'));          // administrators only
app.use('/api/medicines', require('./routes/medicines'));

app.use(notFound);
app.use(errorHandler);

module.exports = app;
