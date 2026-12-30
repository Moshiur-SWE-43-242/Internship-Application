'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const Redis = require('ioredis');
const { CACHE_PREFIX, createCache } = require('../../lib/cache');

const redisUrl = String(process.env.REDIS_URL || '').trim();

test('Redis 7 cache integration: TTL, coalescing, isolation, invalidation, and reconnect', {
  skip: redisUrl ? false : 'Set REDIS_URL to a disposable Redis 7 instance.',
}, async () => {
  const redis = new Redis(redisUrl, { connectTimeout: 2000, maxRetriesPerRequest: 1 });
  const peerRedis = new Redis(redisUrl, { connectTimeout: 2000, maxRetriesPerRequest: 1 });
  const category = `integration-${crypto.randomBytes(8).toString('hex')}`;
  const cacheKey = (name) => `${CACHE_PREFIX}${category}:${name}`;
  const firstCache = createCache({
    getRedisClient: () => redis,
    commandTimeoutMs: 2000,
    coalesceWaitMs: 3000,
    ttlJitterPercent: 0,
    logger: { warn() {} },
  });
  const secondCache = createCache({
    getRedisClient: () => peerRedis,
    commandTimeoutMs: 2000,
    coalesceWaitMs: 3000,
    ttlJitterPercent: 0,
    logger: { warn() {} },
  });

  try {
    const info = await redis.info('server');
    const version = info.match(/(?:^|\r?\n)redis_version:([^\r\n]+)/)?.[1];
    assert.ok(version?.startsWith('7.'), `Expected Redis 7, received ${version || 'unknown version'}`);

    await firstCache.setCache(cacheKey('json'), { ready: true }, 30);
    assert.deepEqual(await secondCache.getCache(cacheKey('json')), { ready: true });

    await firstCache.setCache(cacheKey('expires'), { stale: true }, 1);
    await new Promise((resolve) => setTimeout(resolve, 1100));
    assert.equal(await secondCache.getCache(cacheKey('expires')), undefined);

    let fetches = 0;
    const coalesced = async () => {
      fetches += 1;
      await new Promise((resolve) => setTimeout(resolve, 40));
      return { result: 'shared' };
    };
    const [one, two] = await Promise.all([
      firstCache.remember(cacheKey('coalesced'), 30, coalesced),
      firstCache.remember(cacheKey('coalesced'), 30, coalesced),
    ]);
    assert.deepEqual(one, { result: 'shared' });
    assert.deepEqual(two, { result: 'shared' });
    assert.equal(fetches, 1);

    await firstCache.remember(cacheKey('scoped-a'), 30, async () => ({ total: 1 }));
    await firstCache.remember(cacheKey('scoped-b'), 30, async () => ({ total: 2 }));
    assert.deepEqual(await secondCache.getCache(cacheKey('scoped-a')), { total: 1 });
    assert.deepEqual(await secondCache.getCache(cacheKey('scoped-b')), { total: 2 });

    await secondCache.invalidateCacheByPattern(`${CACHE_PREFIX}${category}:*`);
    const refreshed = await firstCache.remember(cacheKey('json'), 30, async () => ({ ready: false }));
    assert.deepEqual(refreshed, { ready: false });

    redis.disconnect();
    await redis.connect();
    assert.equal(await redis.ping(), 'PONG');
    assert.deepEqual(await secondCache.getCache(cacheKey('json')), { ready: false });
  } finally {
    let cursor = '0';
    do {
      const [nextCursor, keys] = await redis.scan(cursor, 'MATCH', `${CACHE_PREFIX}${category}:*`, 'COUNT', 100);
      cursor = nextCursor;
      if (keys.length) await redis.del(...keys);
    } while (cursor !== '0');
    await redis.del(`${CACHE_PREFIX}version:${category}`);
    await Promise.all([redis.quit(), peerRedis.quit()]);
  }
});
