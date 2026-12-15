const express = require('express');
const pool = require('../config/db');
const { authenticate, requireRole } = require('../middleware/auth');
const { validateQuestionnaire } = require('../utils/questionnaireValidator');
const { publicDefinition } = require('../questionnaire/definition');
const service = require('../services/questionnaireService');

const router = express.Router();
router.use(authenticate, requireRole('patient'));

// GET /api/questionnaire  - questions and options for the symptom checker
router.get('/', (req, res) => {
  res.json({ questionnaire: publicDefinition() });
});

// POST /api/questionnaire/submissions  - answer the questionnaire, get recommendations
router.post('/submissions', async (req, res, next) => {
  try {
    const { errors, value } = validateQuestionnaire(req.body);
    if (Object.keys(errors).length) return res.status(400).json({ message: 'Please fix the highlighted answers.', errors });
    const assessment = await service.createAssessment(pool, req.user.id, value);
    res.status(201).json({ assessment });
  } catch (err) {
    next(err);
  }
});

// GET /api/questionnaire/submissions  - the logged-in patient's past assessments
router.get('/submissions', async (req, res, next) => {
  try {
    res.json({ assessments: await service.listAssessments(pool, req.user.id) });
  } catch (err) {
    next(err);
  }
});

// GET /api/questionnaire/submissions/:id  - one of the patient's own assessments
router.get('/submissions/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(404).json({ message: 'Assessment not found.' });
    const assessment = await service.getAssessment(pool, req.user.id, id);
    if (!assessment) return res.status(404).json({ message: 'Assessment not found.' });
    res.json({ assessment });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
