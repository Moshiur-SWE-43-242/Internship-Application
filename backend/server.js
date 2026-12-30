'use strict';

require('dotenv').config();

const { loadConfig } = require('./config/env');
const http = require('http');
const { initializeDatabase, closeDatabase, getSmtp } = require('./lib/db');
const { isSmtpConfigured, sendMailDirect } = require('./lib/mailer');
const { initEmailQueue, closeQueueAndRedis } = require('./lib/queue');
const logger = require('./lib/logger');
const { createApp } = require('./app');

function listen(app, config) {
  const server = http.createServer(app);
  let listening = false;

  return new Promise((resolve, reject) => {
    const onListening = () => {
      listening = true;
      resolve(server);
    };
    const onError = (error) => {
      if (!listening) {
        server.removeListener('listening', onListening);
        server.removeListener('error', onError);
        reject(error);
        return;
      }
      logger.error('HTTP server error', { error: error.message });
    };

    server.once('listening', onListening);
    server.on('error', onError);
    server.listen(config.port, config.host);
  });
}

async function startServer() {
  const config = loadConfig();
  await initializeDatabase(config);
  const queueInfo = initEmailQueue(sendMailDirect);
  const smtp = await getSmtp();

  const app = createApp();
  let server;
  try {
    server = await listen(app, config);
  } catch (error) {
    if (error.code === 'EADDRINUSE') {
      error.message = `Port ${config.port} on ${config.host} is already in use. Check whether the portal is already running, or set PORT to a different port to start another instance.`;
    }
    throw error;
  }
  logger.info('M-Square Devs Portal started', {
    url: `http://${config.host}:${config.port}`,
    env: config.nodeEnv,
    emailMode: isSmtpConfigured(smtp) ? 'smtp' : 'unconfigured',
    emailQueue: queueInfo.enabled ? 'bullmq' : 'direct',
  });

  let shuttingDown = false;
  const shutdown = (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info('Graceful shutdown initiated', { signal });

    const forceCloseTimer = setTimeout(() => {
      logger.error('Graceful shutdown timed out; forcing connection close');
      if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    }, 15000);
    forceCloseTimer.unref();

    server.close(async (err) => {
      clearTimeout(forceCloseTimer);
      if (err) {
        logger.error('HTTP server close failed', { error: err.message });
        process.exitCode = 1;
      }
      await closeQueueAndRedis().catch(() => {});
      await closeDatabase().catch((closeErr) => {
        logger.error('MongoDB close failed', { error: closeErr.message });
        process.exitCode = 1;
      });
      logger.info('Shutdown complete');
    });
  };

  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));
}

if (require.main === module) {
  startServer().catch(async (err) => {
    const message = String(err.message || err);
    if (/MongoServerSelectionError/i.test(err.name || '') && /TLS|SSL|alert number 80|handshake/i.test(message)) {
      logger.error('MongoDB TLS handshake failed. Check Atlas cluster status and Network Access IP whitelist (do NOT disable TLS validation).');
    }
    logger.error('Startup failed', { error: message });
    await closeQueueAndRedis().catch(() => {});
    await closeDatabase().catch(() => {});
    process.exitCode = 1;
  });
}

module.exports = { listen, startServer };
