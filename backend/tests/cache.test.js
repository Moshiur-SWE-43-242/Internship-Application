'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { CACHE_PREFIX, createCache } = require('../lib/cache');

function createMemoryRedis() {
  const values = new Map();
  const ttls = new Map();
  return {
    values,
    ttls,
    async get(key) {
      return values.get(key);
    },
    async set(key, value, _expiryMode, ttl) {
      values.set(key, value);
      ttls.set(key, ttl);
      return 'OK';
    },
    async incr(key) {
      const next = Number(values.get(key) || 0) + 1;
      values.set(key, String(next));
      return next;
    },
    async del(...keys) {
      let deleted = 0;
      keys.forEach((key) => {
        if (values.delete(key)) deleted += 1;
        ttls.delete(key);
      });
      return deleted;
    },
    async scan(_cursor, _match, pattern) {
      const regex = new RegExp(`^${pattern.split('*').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);
      return ['0', [...values.keys()].filter((key) => regex.test(key))];
    },
  };
}

function createTestCache(redis) {
  return createCache({
    getRedisClient: () => redis,
    logger: { warn() {} },
    ttlJitterPercent: 0,
  });
}

test('Redis cache remembers JSON values and invalidates matching keys', async () => {
  const redis = createMemoryRedis();
  const cache = createTestCache(redis);
  let fetches = 0;
  const fetchValue = async () => {
    fetches += 1;
    return { published: true };
  };

  assert.deepEqual(await cache.remember(`${CACHE_PREFIX}public-config:v1`, 60, fetchValue), { published: true });
  assert.deepEqual(await cache.remember(`${CACHE_PREFIX}public-config:v1`, 60, fetchValue), { published: true });
  assert.equal(fetches, 1);
  assert.equal((await cache.getCacheStats()).hits, 1);

  assert.equal(await cache.invalidateCacheByTag('public-config'), 1);
  assert.equal(redis.values.has(`${CACHE_PREFIX}public-config:v1`), false);
  assert.equal(redis.values.get(`${CACHE_PREFIX}version:public-config`), '1');
});

test('Redis failures fall back to the source fetch without returning cached private data', async () => {
  const cache = createTestCache({
    async get() { throw new Error('Redis unavailable'); },
    async set() { throw new Error('Redis unavailable'); },
  });
  let fetches = 0;
  const value = await cache.remember(`${CACHE_PREFIX}public-form:test`, 30, async () => {
    fetches += 1;
    return { fields: [] };
  });

  assert.deepEqual(value, { fields: [] });
  assert.equal(fetches, 1);
  assert.equal(cache.getCacheStats().errors, 1);
  assert.equal(cache.getCacheStats().circuitOpen, true);
});

test('Concurrent misses for the same key share one source fetch', async () => {
  const cache = createTestCache(createMemoryRedis());
  let fetches = 0;
  const fetchValue = async () => {
    fetches += 1;
    await new Promise((resolve) => setTimeout(resolve, 20));
    return { total: 3 };
  };

  const values = await Promise.all([
    cache.remember(`${CACHE_PREFIX}hr-aggregate:test`, 30, fetchValue),
    cache.remember(`${CACHE_PREFIX}hr-aggregate:test`, 30, fetchValue),
  ]);
  assert.deepEqual(values, [{ total: 3 }, { total: 3 }]);
  assert.equal(fetches, 1);
  assert.equal(cache.getCacheStats().coalesced, 1);
});

test('Invalidation prevents an in-flight stale fetch from repopulating the cache', async () => {
  const redis = createMemoryRedis();
  const cache = createTestCache(redis);
  let releaseFirstFetch;
  let signalFirstFetch;
  const firstFetchStarted = new Promise((resolve) => { signalFirstFetch = resolve; });
  const first = cache.remember(`${CACHE_PREFIX}public-config:v1`, 60, async () => {
    signalFirstFetch();
    await new Promise((resolve) => { releaseFirstFetch = resolve; });
    return { version: 1 };
  });
  await firstFetchStarted;

  await cache.invalidateCacheByTag('public-config');
  assert.deepEqual(
    await cache.remember(`${CACHE_PREFIX}public-config:v1`, 60, async () => ({ version: 2 })),
    { version: 2 }
  );
  releaseFirstFetch();
  assert.deepEqual(await first, { version: 1 });
  assert.deepEqual(await cache.getCache(`${CACHE_PREFIX}public-config:v1`), { version: 2 });
});

test('Invalidation on one cache instance is visible to another instance', async () => {
  const redis = createMemoryRedis();
  const firstInstance = createTestCache(redis);
  const secondInstance = createTestCache(redis);
  await firstInstance.remember(`${CACHE_PREFIX}public-config:v1`, 60, async () => ({ version: 1 }));

  await secondInstance.invalidateCacheByTag('public-config');
  const fresh = await firstInstance.remember(`${CACHE_PREFIX}public-config:v1`, 60, async () => ({ version: 2 }));
  assert.deepEqual(fresh, { version: 2 });
  assert.deepEqual(await firstInstance.getCache(`${CACHE_PREFIX}public-config:v1`), { version: 2 });
});

test('A delayed Redis SET cannot restore stale data after cross-instance invalidation', async () => {
  const redis = createMemoryRedis();
  const originalSet = redis.set.bind(redis);
  let releaseSet;
  let signalSet;
  const setStarted = new Promise((resolve) => { signalSet = resolve; });
  redis.set = async (...args) => {
    signalSet();
    await new Promise((resolve) => { releaseSet = resolve; });
    return originalSet(...args);
  };
  const firstInstance = createTestCache(redis);
  const secondInstance = createTestCache(redis);
  const pending = firstInstance.remember(`${CACHE_PREFIX}public-config:v1`, 60, async () => ({ version: 1 }));
  await setStarted;

  await secondInstance.invalidateCacheByTag('public-config');
  releaseSet();
  assert.deepEqual(await pending, { version: 1 });
  assert.equal(await firstInstance.getCache(`${CACHE_PREFIX}public-config:v1`), undefined);
});

test('Cache rejects keys and invalidation patterns outside the namespace', async () => {
  const cache = createTestCache(createMemoryRedis());
  assert.equal(await cache.getCache('unscoped:key'), undefined);
  assert.equal(await cache.invalidateCacheByTag('../users'), 0);
  assert.equal(cache.getCacheStats().bypasses, 2);
});

test('Configured Redis expirations never exceed one day after jitter', async () => {
  const redis = createMemoryRedis();
  const cache = createTestCache(redis);
  await cache.setCache(`${CACHE_PREFIX}public-config:v1`, { safe: true }, 200000);
  assert.equal(redis.ttls.get(`${CACHE_PREFIX}public-config:v1`), 86400);
});
