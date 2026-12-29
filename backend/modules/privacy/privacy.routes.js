'use strict';

const crypto = require('crypto');
const express = require('express');
const { getCollection, getSettings } = require('../../lib/db');
const { requireVerified } = require('../../lib/auth');
const { buildNotificationEmail, sendMail } = require('../../lib/mailer');
const { logAudit } = require('../audit/audit.service');

const router = express.Router();

function publicRequest(doc) {
  return {
    id: doc.id,
    status: doc.status,
    executionState: doc.executionState || '',
    submittedAt: doc.submittedAt,
    updatedAt: doc.updatedAt,
    decisionAt: doc.decisionAt || null,
    decisionReason: doc.decisionReason || '',
  };
}

router.get('/deletion-requests/mine', requireVerified, async (req, res) => {
  const requests = await getCollection('deletionRequests')
    .find({ userId: req.user.id }, { projection: { _id: 0, userId: 0 } })
    .sort({ submittedAt: -1 })
    .limit(50)
    .toArray();
  res.json({ requests: requests.map(publicRequest) });
});

router.post('/deletion-requests', requireVerified, async (req, res) => {
  if (req.user.role !== 'user') {
    return res.status(403).json({ error: 'Deletion requests are available through the applicant account workflow.' });
  }

  const requests = getCollection('deletionRequests');
  const existing = await requests.findOne({ userId: req.user.id, active: true });
  if (existing) {
    return res.status(409).json({
      error: 'You already have an active deletion request.',
      request: publicRequest(existing),
    });
  }

  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const doc = {
    _id: id,
    id,
    userId: req.user.id,
    status: 'pending',
    executionState: '',
    active: true,
    submittedAt: now,
    updatedAt: now,
    decisionAt: null,
    decisionBy: null,
    decisionReason: '',
  };

  try {
    await requests.insertOne(doc);
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ error: 'You already have an active deletion request.' });
    }
    throw err;
  }

  await logAudit({
    action: 'privacy.deletion_requested',
    targetType: 'deletionRequest',
    targetId: doc.id,
    req,
  });

  const settings = await getSettings();
  const emailPayload = buildNotificationEmail({
    firstName: req.user.firstName,
    title: 'Deletion Request Received',
    subject: 'M-Square Devs — Deletion Request Received',
    messageBody: `We received your verified-account data deletion request (${doc.id}). An administrator will review it. No data has been deleted yet. You can check its status in My Applications.`,
    settings,
  });
  const mailResult = await sendMail({
    to: req.user.email,
    recipientName: req.user.name,
    category: 'deletion_request',
    ...emailPayload,
  });

  res.status(201).json({
    request: publicRequest(doc),
    mailStatus: mailResult.status,
    message: mailResult.status === 'sent_smtp' || mailResult.status === 'queued'
      ? 'Your request was recorded and a confirmation email was sent or queued.'
      : 'Your request was recorded, but the confirmation email could not be sent. Please contact support.',
  });
});

module.exports = router;
