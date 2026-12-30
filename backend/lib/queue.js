'use strict';

const logger = require('./logger');

let redisClient = null;
let emailQueue = null;
let emailWorker = null;
let IORedis = null;

function getRedisClient() {
  const url = String(process.env.REDIS_URL || '').trim();
  if (!url) return null;
  if (redisClient) return redisClient;

  try {
    IORedis = IORedis || require('ioredis');
    redisClient = new IORedis(url, {
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
      lazyConnect: false,
    });
    redisClient.on('error', (err) => {
      logger.warn('Redis connection error', { error: err.message });
    });
    redisClient.on('connect', () => {
      logger.info('Redis connected');
    });
    return redisClient;
  } catch (err) {
    logger.warn('Redis initialization skipped', { error: err.message });
    return null;
  }
}

function getRedisStatus() {
  if (!String(process.env.REDIS_URL || '').trim()) return 'disabled';
  return redisClient?.status || 'not_connected';
}

/**
 * Initializes BullMQ email queue & worker when REDIS_URL is configured.
 * If Redis is not configured, mailer executes directly without blocking startup.
 */
function initEmailQueue(sendMailDirect) {
  const conn = getRedisClient();
  if (!conn) return { enabled: false };

  try {
    const { Queue, Worker } = require('bullmq');
    emailQueue = new Queue('msd-emails', {
      connection: conn,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 3000 },
        removeOnComplete: { count: 200 },
        removeOnFail: { count: 200 },
      },
    });

    emailWorker = new Worker(
      'msd-emails',
      async (job) => {
        const result = await sendMailDirect(job.data);
        if (result.status !== 'sent_smtp') {
          throw new Error(result.error || `Mail failed (${result.status})`);
        }
        return result;
      },
      { connection: conn, concurrency: 3 }
    );

    emailWorker.on('failed', (job, err) => {
      logger.warn('Email job failed', { jobId: job?.id, category: job?.data?.category, error: err.message });
    });

    logger.info('BullMQ email queue active');
    return { enabled: true };
  } catch (err) {
    logger.warn('BullMQ unavailable, falling back to direct mail send', { error: err.message });
    return { enabled: false };
  }
}

async function enqueueEmail(payload, sendMailDirect) {
  // OTP & MFA emails should stay low-latency (send immediately if queue unavailable).
  if (emailQueue && payload.category !== 'otp_verification' && payload.category !== 'password_reset') {
    try {
      const job = await emailQueue.add(payload.category || 'email', payload);
      return { status: 'queued', jobId: job.id, mode: 'bullmq' };
    } catch (err) {
      logger.warn('Failed to enqueue email, sending directly', { error: err.message });
    }
  }
  return sendMailDirect(payload);
}

async function closeQueueAndRedis() {
  if (emailWorker) {
    await emailWorker.close().catch(() => {});
    emailWorker = null;
  }
  if (emailQueue) {
    await emailQueue.close().catch(() => {});
    emailQueue = null;
  }
  if (redisClient) {
    await redisClient.quit().catch(() => {});
    redisClient = null;
  }
}

module.exports = {
  getRedisClient,
  getRedisStatus,
  initEmailQueue,
  enqueueEmail,
  closeQueueAndRedis,
  isQueueEnabled: () => Boolean(emailQueue),
};
