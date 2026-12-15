// Wraps an async route handler: known errors (HttpError) become { message, errors } responses
// with their status code; anything else goes to the central errorHandler (generic 500).
const { HttpError } = require('../services/doctorService');

const route = (fn) => async (req, res, next) => {
  try {
    await fn(req, res, next);
  } catch (err) {
    if (err instanceof HttpError) {
      return res.status(err.status).json(err.errors ? { message: err.message, errors: err.errors } : { message: err.message });
    }
    next(err);
  }
};

const badRequest = (res, errors, message = 'Please fix the highlighted fields.') => res.status(400).json({ message, errors });

module.exports = { route, badRequest };
