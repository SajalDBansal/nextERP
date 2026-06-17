import { createClient } from "redis";
import config from "../config/config";

type CacheValue = {
  value: string;
  expiresAt: number;
};

const memoryCache = new Map<string, CacheValue>();

let redisClient: ReturnType<typeof createClient> | null = null;
let redisConnectPromise: Promise<unknown> | null = null;

const getRedisClient = async () => {
  if (!config.REDIS_URL) {
    return null;
  }

  if (!redisClient) {
    redisClient = createClient({ url: config.REDIS_URL });
    redisClient.on("error", (error) => {
      console.warn("Redis cache unavailable:", error.message);
    });
  }

  if (!redisClient.isOpen) {
    redisConnectPromise = redisConnectPromise ?? redisClient.connect();
    await redisConnectPromise.catch(() => null);
    redisConnectPromise = null;
  }

  return redisClient.isOpen ? redisClient : null;
};

export const cache = {
  async get(key: string): Promise<string | null> {
    const redis = await getRedisClient();

    if (redis) {
      return redis.get(key);
    }

    const item = memoryCache.get(key);

    if (!item) {
      return null;
    }

    if (item.expiresAt <= Date.now()) {
      memoryCache.delete(key);
      return null;
    }

    return item.value;
  },

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    const redis = await getRedisClient();

    if (redis) {
      await redis.setEx(key, ttlSeconds, value);
      return;
    }

    memoryCache.set(key, {
      value,
      expiresAt: Date.now() + ttlSeconds * 1000,
    });
  },

  async del(key: string): Promise<void> {
    const redis = await getRedisClient();

    if (redis) {
      await redis.del(key);
      return;
    }

    memoryCache.delete(key);
  },

  async getJson<T>(key: string): Promise<T | null> {
    const value = await this.get(key);
    return value ? (JSON.parse(value) as T) : null;
  },

  async setJson<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
    await this.set(key, JSON.stringify(value), ttlSeconds);
  },

  async delByPrefix(prefix: string): Promise<void> {
    const redis = await getRedisClient();
    const pattern = `${prefix}*`;

    if (redis) {
      const keys = await redis.keys(pattern);

      if (keys.length > 0) {
        await redis.del(keys);
      }

      return;
    }

    for (const key of Array.from(memoryCache.keys())) {
      if (key.startsWith(prefix)) {
        memoryCache.delete(key);
      }
    }
  },
};
