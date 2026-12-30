'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { listen } = require('../server');

test('HTTP startup rejects an occupied port without an unhandled server error', async () => {
  const app = (_req, res) => res.end('ok');
  const first = await listen(app, { host: '127.0.0.1', port: 0 });
  const { port } = first.address();

  try {
    await assert.rejects(listen(app, { host: '127.0.0.1', port }), { code: 'EADDRINUSE' });
  } finally {
    await new Promise((resolve, reject) => {
      first.close((error) => error ? reject(error) : resolve());
    });
  }
});
