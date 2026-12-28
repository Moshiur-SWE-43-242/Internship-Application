'use strict';

const { hasUnsafeMongoKey } = require('../lib/validators');

/**
 * Rejects request bodies or query parameters containing MongoDB operator keys ($ne, $gt, etc.),
 * dotted keys, or prototype-pollution keys (__proto__, constructor, prototype).
 */
function sanitizeRequestMiddleware(req, res, next) {
  if (hasUnsafeMongoKey(req.body)) {
    return res.status(400).json({ error: 'Request body contains disallowed characters or keys.' });
  }
  if (hasUnsafeMongoKey(req.query)) {
    return res.status(400).json({ error: 'Query parameters contain disallowed characters or keys.' });
  }
  next();
}

module.exports = { sanitizeRequestMiddleware };
