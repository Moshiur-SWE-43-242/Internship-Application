'use strict';

const multer = require('multer');
const logger = require('../lib/logger');

function notFoundApiHandler(_req, res) {
  res.status(404).json({ error: 'API endpoint not found.' });
}

function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);

  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Malformed JSON request body.' });
  }
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request payload is too large.' });
  }
  if (err instanceof multer.MulterError) {
    const pdfLimitMb = Math.ceil((Number(process.env.MAX_PDF_BYTES) || 10 * 1024 * 1024) / (1024 * 1024));
    const msg = err.code === 'LIMIT_FILE_SIZE'
      ? err.field === 'applicantPhoto'
        ? 'Applicant photo must be 5 MB or smaller.'
        : `The PDF file must be ${pdfLimitMb} MB or smaller.`
      : err.code === 'LIMIT_FILE_COUNT'
        ? 'Too many files were attached to this application.'
        : 'The uploaded file could not be accepted.';
    return res.status(400).json({ error: msg });
  }
  if (err && ['Only PDF files (.pdf) are accepted.', 'Applicant photo must be a JPEG or PNG image.'].includes(err.message)) {
    return res.status(400).json({ error: err.message });
  }
  if (err && err.code === 11000) {
    return res.status(409).json({ error: 'A duplicate record already exists.' });
  }

  logger.error('Unhandled API error', {
    method: req.method,
    path: req.path,
    userId: req.user?.id || null,
    error: err?.message || String(err),
  });

  res.status(err?.statusCode && err.statusCode >= 400 && err.statusCode < 500 ? err.statusCode : 500).json({
    error: err?.publicMessage || 'An internal server error occurred.',
  });
}

module.exports = {
  notFoundApiHandler,
  errorHandler,
};
