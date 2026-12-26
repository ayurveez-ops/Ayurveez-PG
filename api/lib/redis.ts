import { Redis } from '@upstash/redis';

interface MemoryBucket {
  count: number;
  expiresAt: number;
}

const memoryRate = new Map<string, MemoryBucket>();
const memoryIdempotency = new Map<string, number>();

let cachedClient: Redis | null | undefined;

function getRedisClient(): Redis | null {
  if (cachedClient !== undefined) return cachedClient;
  const url = (process.env.UPSTASH_REDIS_REST_URL || '').trim();
  const token = (process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
  if (!url || !token) {
    cachedClient = null;
    return null;
  }
  cachedClient = new Redis({ url, token });
  return cachedClient;
}

export function isRedisConfigured(): boolean {
  return Boolean(
    (process.env.UPSTASH_REDIS_REST_URL || '').trim() &&
      (process.env.UPSTASH_REDIS_REST_TOKEN || '').trim()
  );
}

/**
 * Fixed-window rate limiter backed by Upstash Redis (falls back to in-memory
 * Map when Redis env vars are not configured in preview/local dev).
 */
export async function checkRateLimit(
  key: string,
  maxRequests: number,
  windowSeconds: number
): Promise<{ allowed: boolean; remaining: number; resetSeconds: number; backend: 'redis' | 'memory' }> {
  const redis = getRedisClient();
  const safeKey = `ayz:rl:${key.slice(0, 120)}`;

  if (redis) {
    try {
      const count = await redis.incr(safeKey);
      if (count === 1) {
        await redis.expire(safeKey, windowSeconds);
      }
      const ttl = await redis.ttl(safeKey);
      return {
        allowed: count <= maxRequests,
        remaining: Math.max(0, maxRequests - count),
        resetSeconds: ttl > 0 ? ttl : windowSeconds,
        backend: 'redis'
      };
    } catch {
      // Fail over cleanly to memory bucket if Redis is transiently unreachable
    }
  }

  const now = Date.now();
  const existing = memoryRate.get(safeKey);
  if (!existing || now >= existing.expiresAt) {
    memoryRate.set(safeKey, { count: 1, expiresAt: now + windowSeconds * 1000 });
    return {
      allowed: true,
      remaining: Math.max(0, maxRequests - 1),
      resetSeconds: windowSeconds,
      backend: 'memory'
    };
  }
  existing.count += 1;
  return {
    allowed: existing.count <= maxRequests,
    remaining: Math.max(0, maxRequests - existing.count),
    resetSeconds: Math.max(1, Math.ceil((existing.expiresAt - now) / 1000)),
    backend: 'memory'
  };
}

/**
 * Claims an idempotency key for `ttlSeconds`. Returns true if newly claimed,
 * false if a request with this key was already processed inside the TTL window.
 */
export async function claimIdempotencyKey(
  key: string,
  ttlSeconds = 300
): Promise<{ claimed: boolean; backend: 'redis' | 'memory' }> {
  const safeKey = `ayz:idem:${key.slice(0, 160)}`;
  const redis = getRedisClient();

  if (redis) {
    try {
      const result = await redis.set(safeKey, '1', { nx: true, ex: ttlSeconds });
      return { claimed: result === 'OK', backend: 'redis' };
    } catch {
      // Fallback below
    }
  }

  const now = Date.now();
  const expiresAt = memoryIdempotency.get(safeKey);
  if (expiresAt && now < expiresAt) {
    return { claimed: false, backend: 'memory' };
  }
  memoryIdempotency.set(safeKey, now + ttlSeconds * 1000);
  if (memoryIdempotency.size > 5000) {
    for (const [k, exp] of memoryIdempotency.entries()) {
      if (now >= exp) memoryIdempotency.delete(k);
    }
  }
  return { claimed: true, backend: 'memory' };
}
