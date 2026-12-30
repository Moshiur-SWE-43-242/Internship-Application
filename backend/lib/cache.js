'use strict';

const { getRedisClient, getRedisStatus } = require('./queue');
const logger = require('./logger');

const CACHE_PREFIX = 'msd:cache:';
const DEFAULT_COMMAND_TIMEOUT_MS = 250;
const DEFAULT_COALESCE_WAIT_MS = 5000;
const CIRCUIT_BREAKER_MS = 5000;

function positiveInt(value, fallback) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function configuredTtl(envName, fallback) {
  return Math.min(86400, positiveInt(process.env[envName], fallback));
}

function createCache(options = {}) {
  const clientProvider = options.getRedisClient || getRedisClient;
  const commandTimeoutMs = positiveInt(options.commandTimeoutMs || process.env.CACHE_COMMAND_TIMEOUT_MS, DEFAULT_COMMAND_TIMEOUT_MS);
  const coalesceWaitMs = positiveInt(options.coalesceWaitMs || process.env.CACHE_COALESCE_WAIT_MS, DEFAULT_COALESCE_WAIT_MS);
  const jitterPercent = Math.min(50, Math.max(0, Number(options.ttlJitterPercent ?? process.env.CACHE_TTL_JITTER_PERCENT ?? 10) || 0));
  const log = options.logger || logger;
  const inFlight = new Map();
  const invalidationEpochs = new Map();
  let circuitOpenUntil = 0;
  let lastFailureLogAt = 0;
  const stats = {
    hits: 0,
    misses: 0,
    writes: 0,
    invalidations: 0,
    errors: 0,
    bypasses: 0,
    coalesced: 0,
    coalesceTimeouts: 0,
    mongoFallbacks: 0,
    redisLatencyMsTotal: 0,
    redisOperations: 0,
  };

  function validKey(key) {
    return typeof key === 'string' && key.startsWith(CACHE_PREFIX) && /^[a-z0-9:_-]+$/i.test(key.slice(CACHE_PREFIX.length));
  }

  function validPattern(pattern) {
    return typeof pattern === 'string' && pattern.startsWith(CACHE_PREFIX) && /^[a-z0-9:_*-]+$/i.test(pattern.slice(CACHE_PREFIX.length));
  }

  function matchesPattern(key, pattern) {
    const regex = new RegExp(`^${pattern.split('*').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);
    return regex.test(key);
  }

  function getInvalidationEpoch(key) {
    return [...invalidationEpochs]
      .filter(([pattern]) => matchesPattern(key, pattern))
      .map(([pattern, epoch]) => `${pattern}:${epoch}`)
      .sort()
      .join('|');
  }

  function getVersionKey(key) {
    const category = key.slice(CACHE_PREFIX.length).split(':', 1)[0];
    return `${CACHE_PREFIX}version:${category}`;
  }

  async function getCacheEpoch(key) {
    const localEpoch = getInvalidationEpoch(key);
    const sharedEpoch = await runRedis('version-read', (client) => client.get(getVersionKey(key)));
    return `${localEpoch}:${sharedEpoch || '0'}`;
  }

  function reportFailure(operation, error) {
    stats.errors += 1;
    circuitOpenUntil = Date.now() + CIRCUIT_BREAKER_MS;
    if (Date.now() - lastFailureLogAt > CIRCUIT_BREAKER_MS) {
      lastFailureLogAt = Date.now();
      log.warn('Redis cache operation failed; reads will fall back to MongoDB', {
        operation,
        error: String(error?.message || error).slice(0, 180),
      });
    }
  }

  function getClient(operation) {
    if (Date.now() < circuitOpenUntil) {
      stats.bypasses += 1;
      return null;
    }
    try {
      const client = clientProvider();
      if (!client) {
        stats.bypasses += 1;
        return null;
      }
      return client;
    } catch (error) {
      reportFailure(operation, error);
      return null;
    }
  }

  async function runRedis(operation, action) {
    const client = getClient(operation);
    if (!client) return undefined;
    const startedAt = Date.now();
    let timer;
    try {
      const result = await Promise.race([
        action(client),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('Redis cache command timed out.')), commandTimeoutMs);
          timer.unref?.();
        }),
      ]);
      stats.redisLatencyMsTotal += Date.now() - startedAt;
      stats.redisOperations += 1;
      return result;
    } catch (error) {
      reportFailure(operation, error);
      return undefined;
    } finally {
      clearTimeout(timer);
    }
  }

  async function getCache(key) {
    if (!validKey(key)) {
      stats.bypasses += 1;
      return undefined;
    }
    const serialized = await runRedis('get', (client) => client.get(key));
    if (typeof serialized !== 'string') return undefined;
    try {
      const value = JSON.parse(serialized);
      stats.hits += 1;
      return value;
    } catch (error) {
      stats.errors += 1;
      log.warn('Discarding malformed Redis cache value', { error: String(error.message).slice(0, 180) });
      await deleteCache(key);
      return undefined;
    }
  }

  async function setCache(key, value, ttlSeconds) {
    if (!validKey(key) || !Number.isFinite(Number(ttlSeconds)) || Number(ttlSeconds) <= 0 || value === undefined || value === null) {
      stats.bypasses += 1;
      return false;
    }

    let serialized;
    try {
      serialized = JSON.stringify(value);
      if (typeof serialized !== 'string') return false;
    } catch (error) {
      stats.errors += 1;
      log.warn('Skipping non-serializable Redis cache value', { error: String(error.message).slice(0, 180) });
      return false;
    }

    const jitter = 1 + ((Math.random() * 2 - 1) * jitterPercent / 100);
    const ttl = Math.min(86400, Math.max(1, Math.round(Math.min(86400, Number(ttlSeconds)) * jitter)));
    const result = await runRedis('set', (client) => client.set(key, serialized, 'EX', ttl));
    if (result === 'OK') {
      stats.writes += 1;
      return true;
    }
    return false;
  }

  async function deleteCache(key) {
    if (!validKey(key)) {
      stats.bypasses += 1;
      return false;
    }
    const result = await runRedis('delete', (client) => client.del(key));
    if (typeof result === 'number' && result > 0) stats.invalidations += result;
    return typeof result === 'number';
  }

  async function deleteCacheByPattern(pattern) {
    if (!validPattern(pattern)) {
      stats.bypasses += 1;
      return 0;
    }
    invalidationEpochs.set(pattern, (invalidationEpochs.get(pattern) || 0) + 1);
    for (const key of inFlight.keys()) {
      if (matchesPattern(key, pattern)) inFlight.delete(key);
    }
    const category = pattern.slice(CACHE_PREFIX.length).split(':', 1)[0];
    await runRedis('version-increment', (redis) => redis.incr(`${CACHE_PREFIX}version:${category}`));
    const client = getClient('scan');
    if (!client) return 0;
    let cursor = '0';
    let deleted = 0;
    do {
      const result = await runRedis('scan', (redis) => redis.scan(cursor, 'MATCH', pattern, 'COUNT', 100));
      if (!Array.isArray(result) || result.length !== 2 || !Array.isArray(result[1])) return deleted;
      [cursor] = result;
      const keys = result[1].filter(validKey);
      if (keys.length) {
        const count = await runRedis('delete', (redis) => redis.del(...keys));
        if (typeof count === 'number') deleted += count;
      }
    } while (cursor !== '0');
    stats.invalidations += deleted;
    return deleted;
  }

  async function invalidateCache(key) {
    return deleteCache(key);
  }

  async function invalidateCacheByTag(tag) {
    if (typeof tag !== 'string' || !/^[a-z0-9_-]+$/i.test(tag)) {
      stats.bypasses += 1;
      return 0;
    }
    return deleteCacheByPattern(`${CACHE_PREFIX}${tag}:*`);
  }

  async function remember(key, ttlSeconds, fetchFunction) {
    if (typeof fetchFunction !== 'function') throw new TypeError('remember requires a fetch function.');
    if (!validKey(key)) {
      stats.bypasses += 1;
      stats.mongoFallbacks += 1;
      return fetchFunction();
    }

    const existing = inFlight.get(key);
    if (existing) {
      stats.coalesced += 1;
      const joinEpoch = await getCacheEpoch(key);
      let timer;
      const timeout = new Promise((resolve) => {
        timer = setTimeout(() => resolve({ timedOut: true }), coalesceWaitMs);
        timer.unref?.();
      });
      const shared = await Promise.race([existing.then((value) => ({ value })), timeout]);
      clearTimeout(timer);
      if (!shared.timedOut) {
        const currentEpoch = await getCacheEpoch(key);
        if (shared.value.epoch === currentEpoch && joinEpoch === currentEpoch) return shared.value.value;
        stats.misses += 1;
        stats.mongoFallbacks += 1;
        return fetchFunction();
      }
      stats.coalesceTimeouts += 1;
      stats.mongoFallbacks += 1;
      return fetchFunction();
    }

    const pending = (async () => {
      let epoch = await getCacheEpoch(key);
      const cached = await getCache(key);
      const epochAfterRead = await getCacheEpoch(key);
      if (epoch === epochAfterRead && cached !== undefined) return { value: cached, epoch };
      epoch = epochAfterRead;
      stats.misses += 1;
      stats.mongoFallbacks += 1;
      const value = await fetchFunction();
      if (epoch === await getCacheEpoch(key)) {
        await setCache(key, value, ttlSeconds);
        if (epoch !== await getCacheEpoch(key)) await deleteCache(key);
      }
      return { value, epoch };
    })();
    inFlight.set(key, pending);
    try {
      return (await pending).value;
    } finally {
      if (inFlight.get(key) === pending) inFlight.delete(key);
    }
  }

  function getCacheStats() {
    return {
      ...stats,
      enabled: Boolean(String(process.env.REDIS_URL || '').trim()),
      redisStatus: getRedisStatus(),
      circuitOpen: Date.now() < circuitOpenUntil,
      inFlightRequests: inFlight.size,
    };
  }

  function resetCacheStats() {
    for (const key of Object.keys(stats)) stats[key] = 0;
  }

  return {
    getCache,
    setCache,
    deleteCache,
    deleteCacheByPattern,
    invalidateCacheByPattern: deleteCacheByPattern,
    remember,
    invalidateCache,
    invalidateCacheByTag,
    getCacheStats,
    resetCacheStats,
  };
}

const cache = createCache();

module.exports = {
  CACHE_PREFIX,
  configuredTtl,
  createCache,
  ...cache,
};
