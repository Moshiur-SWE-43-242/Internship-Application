'use strict';

const { rateLimit } = require('express-rate-limit');
const { getRedisClient } = require('./queue');
const logger = require('./logger');

function buildStore(prefix) {
  const client = getRedisClient();
  if (!client) return undefined; // default memory store
  try {
    const { RedisStore } = require('rate-limit-redis');
    return new RedisStore({
      prefix: `msd:rl:${prefix}:`,
      sendCommand: (...args) => client.call(...args),
    });
  } catch (err) {
    logger.warn('Redis rate-limit store unavailable, using memory store', { prefix, error: err.message });
    return undefined;
  }
}

function createLimiter({ prefix, windowMs, limit, message, skip }) {
  const store = buildStore(prefix);
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: message || 'Too many requests. Please try again later.' },
    store,
    skip: skip || (() => process.env.DISABLE_RATE_LIMIT === 'true' && process.env.NODE_ENV === 'test'),
  });
}

module.exports = { createLimiter };
