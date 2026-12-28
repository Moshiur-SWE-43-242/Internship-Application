'use strict';

const crypto = require('crypto');
const { getCollection } = require('../../lib/db');
const { hashIp } = require('../../lib/crypto');
const logger = require('../../lib/logger');

/**
 * Writes an immutable audit log record for security-sensitive or administrative actions.
 * Failures are logged without crashing primary user flows.
 */
async function logAudit({
  action,
  actor = null,
  targetType = '',
  targetId = '',
  metadata = {},
  req = null,
}) {
  try {
    const id = crypto.randomUUID();
    const doc = {
      _id: id,
      id,
      action: String(action || 'unknown'),
      actorId: actor?.id || req?.user?.id || null,
      actorEmail: actor?.email || req?.user?.email || null,
      actorRole: actor?.role || req?.user?.role || null,
      targetType: String(targetType || ''),
      targetId: String(targetId || ''),
      metadata: logger.redactValue('', metadata || {}),
      ipHash: req ? hashIp(req.ip || req.socket?.remoteAddress || '') : '',
      userAgent: req ? String(req.headers?.['user-agent'] || '').slice(0, 180) : '',
      createdAt: new Date().toISOString(),
    };
    await getCollection('auditLogs').insertOne(doc);
  } catch (err) {
    logger.error('Failed to write audit log', { action, error: err.message });
  }
}

module.exports = { logAudit };
