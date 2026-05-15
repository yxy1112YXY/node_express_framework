/**
 * Redis 缓存客户端 - 完整实现
 * 支持 Redis + 内存缓存降级、多级缓存、缓存策略
 */

import Redis from 'ioredis';
import { config } from '../config/env.js';
import { logger } from './utils/logger.js';

// ===========================================
// 类型定义
// ===========================================

export interface CacheOptions {
  ttl?: number; // 秒
  prefix?: string;
}

export interface CacheStats {
  hits: number;
  misses: number;
  hitRate: number;
  keys: number;
  memory?: string;
  redis?: {
    connected: boolean;
    keys: number;
    memory: string;
  };
}

export interface LockOptions {
  ttl?: number; // 锁的过期时间(秒)
  retryCount?: number; // 重试次数
  retryDelay?: number; // 重试延迟(毫秒)
}

// ===========================================
// 多级缓存存储
// ===========================================

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

class MemoryStore {
  private store = new Map<string, CacheEntry<unknown>>();
  private defaultTTL = 300; // 5分钟
  private stats = { hits: 0, misses: 0, keys: 0 };

  set(key: string, value: unknown, ttl = this.defaultTTL): void {
    this.stats.keys = this.store.size;
    this.store.set(key, {
      value,
      expiresAt: Date.now() + ttl * 1000,
    });
    this.stats.keys = this.store.size;
  }

  get<T>(key: string): T | null {
    const item = this.store.get(key);

    if (!item) {
      this.stats.misses++;
      return null;
    }

    if (Date.now() > item.expiresAt) {
      this.store.delete(key);
      this.stats.misses++;
      this.stats.keys = this.store.size;
      return null;
    }

    this.stats.hits++;
    return item.value as T;
  }

  delete(key: string): boolean {
    const deleted = this.store.delete(key);
    this.stats.keys = this.store.size;
    return deleted;
  }

  clear(): void {
    this.store.clear();
    this.stats.keys = 0;
  }

  has(key: string): boolean {
    const item = this.store.get(key);
    if (!item) return false;
    if (Date.now() > item.expiresAt) {
      this.store.delete(key);
      this.stats.keys = this.store.size;
      return false;
    }
    return true;
  }

  cleanup(): number {
    const now = Date.now();
    let cleaned = 0;
    for (const [key, item] of this.store.entries()) {
      if (now > item.expiresAt) {
        this.store.delete(key);
        cleaned++;
      }
    }
    this.stats.keys = this.store.size;
    return cleaned;
  }

  getStats(): { hits: number; misses: number; keys: number } {
    return { ...this.stats };
  }

  keys(): string[] {
    return Array.from(this.store.keys());
  }
}

// ===========================================
// 分布式锁实现
// ===========================================

class RedisLock {
  private client: Redis;

  constructor(client: Redis) {
    this.client = client;
  }

  /**
   * 获取锁
   */
  async acquire(
    resource: string,
    options: LockOptions = {}
  ): Promise<string | null> {
    const {
      ttl = 30,
      retryCount = 3,
      retryDelay = 200,
    } = options;

    const lockKey = `lock:${resource}`;
    const lockValue = `${Date.now()}-${Math.random().toString(36).substring(7)}`;

    for (let i = 0; i < retryCount; i++) {
      // 使用 SET NX EX 原子操作
      const result = await this.client.set(lockKey, lockValue, 'EX', ttl, 'NX');

      if (result === 'OK') {
        logger.debug({ resource, lockValue }, 'Lock acquired');
        return lockValue;
      }

      if (i < retryCount - 1) {
        await this.sleep(retryDelay * (i + 1)); // 指数退避
      }
    }

    logger.warn({ resource }, 'Failed to acquire lock after retries');
    return null;
  }

  /**
   * 释放锁 (仅当锁值匹配时)
   */
  async release(resource: string, lockValue: string): Promise<boolean> {
    const lockKey = `lock:${resource}`;
    const script = `
      if redis.call("get", KEYS[1]) == ARGV[1] then
        return redis.call("del", KEYS[1])
      else
        return 0
      end
    `;

    const result = await this.client.eval(script, 1, lockKey, lockValue);
    return result === 1;
  }

  /**
   * 延长锁的过期时间
   */
  async extend(
    resource: string,
    lockValue: string,
    ttl: number
  ): Promise<boolean> {
    const lockKey = `lock:${resource}`;
    const script = `
      if redis.call("get", KEYS[1]) == ARGV[1] then
        return redis.call("expire", KEYS[1], ARGV[2])
      else
        return 0
      end
    `;

    const result = await this.client.eval(script, 1, lockKey, lockValue, ttl);
    return result === 1;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

// ===========================================
// 缓存装饰器工厂
// ===========================================

type CachedFunction<T extends (...args: unknown[]) => unknown> = T & {
  clearCache: () => void;
  invalidate: (...args: Parameters<T>) => Promise<void>;
};

export function cached<T extends (...args: unknown[]) => unknown>(
  keyPrefix: string,
  options: CacheOptions = {}
): (target: object, propertyKey: string, descriptor: PropertyDescriptor) => void {
  const { ttl = 300, prefix = 'fn' } = options;

  return function (
    _target: object,
    _propertyKey: string,
    descriptor: PropertyDescriptor
  ) {
    const original = descriptor.value;
    const cacheMap = new Map<string, { value: unknown; expiresAt: number }>();

    descriptor.value = async function (...args: Parameters<T>) {
      const cacheKey = `${prefix}:${keyPrefix}:${JSON.stringify(args)}`;
      const cached = cacheMap.get(cacheKey);

      if (cached && Date.now() < cached.expiresAt) {
        return cached.value;
      }

      const result = await (original.apply(this, args) as Promise<unknown>);
      cacheMap.set(cacheKey, {
        value: result,
        expiresAt: Date.now() + ttl * 1000,
      });

      return result;
    };

    (descriptor.value as CachedFunction<T>).clearCache = () => {
      cacheMap.clear();
    };

    (descriptor.value as CachedFunction<T>).invalidate = async (...args: Parameters<T>) => {
      const cacheKey = `${prefix}:${keyPrefix}:${JSON.stringify(args)}`;
      cacheMap.delete(cacheKey);
    };

    return descriptor;
  };
}

// ===========================================
// 缓存批量操作
// ===========================================

interface BatchItem<T> {
  key: string;
  fetchFn: () => Promise<T>;
  ttl?: number;
}

class CacheBatch {
  private items: Map<string, { fetchFn: () => Promise<unknown>; ttl?: number }> = new Map();
  private prefix = 'batch';

  add<T>(key: string, fetchFn: () => Promise<T>, ttl?: number): void {
    this.items.set(`${this.prefix}:${key}`, { fetchFn, ttl });
  }

  async execute<T>(): Promise<Map<string, T>> {
    const results = new Map<string, T>();

    // 使用 pipeline 批量获取
    const pipeline = cache.getClient()?.pipeline();
    if (pipeline) {
      for (const [key] of this.items) {
        pipeline.get(key);
      }

      const pipelineResults = await pipeline.exec();
      const keys = Array.from(this.items.keys());

      for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        const [err, value] = pipelineResults?.[i] || [];
        const item = this.items.get(key)!;

        if (!err && value) {
          try {
            results.set(key.replace(`${this.prefix}:`, ''), JSON.parse(value as string) as T);
          } catch {
            // 解析失败，重新获取
          }
        }

        if (!results.has(key.replace(`${this.prefix}:`, ''))) {
          // 缓存未命中，执行获取函数
          const fetchedValue = await item.fetchFn();
          results.set(key.replace(`${this.prefix}:`, ''), fetchedValue as T);

          // 写入缓存
          if (item.ttl) {
            await cache.set(key.replace(`${this.prefix}:`, ''), fetchedValue, { ttl: item.ttl });
          } else {
            await cache.set(key.replace(`${this.prefix}:`, ''), fetchedValue);
          }
        }
      }
    } else {
      // Fallback to memory cache
      for (const [key, item] of this.items) {
        const cached = memoryStore.get<T>(key.replace(`${this.prefix}:`, ''));
        if (cached !== null) {
          results.set(key.replace(`${this.prefix}:`, ''), cached);
        } else {
          const fetchedValue = await item.fetchFn();
          results.set(key.replace(`${this.prefix}:`, ''), fetchedValue as T);
          memoryStore.set(key.replace(`${this.prefix}:`, ''), fetchedValue, item.ttl);
        }
      }
    }

    this.items.clear();
    return results;
  }
}

// ===========================================
// 缓存主题 (发布/订阅)
// ===========================================

class CachePubSub {
  private subscribers = new Map<string, Set<(message: unknown) => void>>();
  private redisClient: Redis | null = null;

  setRedisClient(client: Redis): void {
    this.redisClient = client;
  }

  /**
   * 发布消息
   */
  async publish(channel: string, message: unknown): Promise<void> {
    if (this.redisClient) {
      await this.redisClient.publish(channel, JSON.stringify(message));
    }

    // 本地订阅者也收到消息
    const channelSubscribers = this.subscribers.get(channel);
    if (channelSubscribers) {
      for (const callback of channelSubscribers) {
        callback(message);
      }
    }
  }

  /**
   * 订阅频道
   */
  subscribe(channel: string, callback: (message: unknown) => void): () => void {
    if (!this.subscribers.has(channel)) {
      this.subscribers.set(channel, new Set());
    }

    this.subscribers.get(channel)!.add(callback);

    // 返回取消订阅函数
    return () => {
      const channelSubscribers = this.subscribers.get(channel);
      if (channelSubscribers) {
        channelSubscribers.delete(callback);
        if (channelSubscribers.size === 0) {
          this.subscribers.delete(channel);
        }
      }
    };
  }

  /**
   * 模式订阅
   */
  psubscribe(pattern: string, callback: (channel: string, message: unknown) => void): () => void {
    const handlers = new Map<string, (message: unknown) => void>();

    const matchPattern = (channel: string): boolean => {
      const regex = new RegExp('^' + pattern.replace('*', '.*') + '$');
      return regex.test(channel);
    };

    const wrappedCallback = (channel: string, message: unknown) => {
      if (matchPattern(channel)) {
        callback(channel, message);
      }
    };

    for (const [channel, callbacks] of this.subscribers) {
      if (matchPattern(channel)) {
        for (const cb of callbacks) {
          handlers.set(channel, cb);
        }
      }
    }

    return () => {
      handlers.clear();
    };
  }
}

// ===========================================
// 主缓存客户端
// ===========================================

class CacheClient {
  private redis: Redis | null = null;
  private connected = false;
  private lock: RedisLock | null = null;
  public pubsub: CachePubSub;
  private reconnectAttempts = 0;
  private maxReconnectAttempts = 10;

  constructor() {
    this.pubsub = new CachePubSub();
  }

  /**
   * 连接 Redis
   */
  async connect(): Promise<void> {
    if (!config.redis.enabled || !config.redis.url) {
      logger.info('Redis disabled, using in-memory cache only');
      return;
    }

    try {
      this.redis = new Redis(config.redis.url, {
        retryStrategy: (times) => {
          if (times > this.maxReconnectAttempts) {
            logger.error('Redis max reconnection attempts reached');
            return null;
          }
          const delay = Math.min(times * 100, 3000);
          logger.info({ attempt: times, delay }, 'Redis reconnecting...');
          return delay;
        },
        maxRetriesPerRequest: 3,
        enableReadyCheck: true,
        lazyConnect: true,
      });

      this.redis.on('connect', () => {
        logger.info('Redis connected');
        this.connected = true;
        this.reconnectAttempts = 0;
        this.pubsub.setRedisClient(this.redis!);
      });

      this.redis.on('error', (error) => {
        logger.error({ error }, 'Redis error');
      });

      this.redis.on('close', () => {
        logger.warn('Redis connection closed');
        this.connected = false;
      });

      await this.redis.connect();
      this.lock = new RedisLock(this.redis);
    } catch (error) {
      logger.warn({ error }, 'Redis connection failed, falling back to memory cache');
      this.connected = false;
    }
  }

  /**
   * 断开连接
   */
  async disconnect(): Promise<void> {
    if (this.redis) {
      await this.redis.quit();
      this.redis = null;
      this.connected = false;
    }
  }

  /**
   * 获取 Redis 客户端实例
   */
  getClient(): Redis | null {
    return this.redis;
  }

  /**
   * 检查是否已连接
   */
  isConnected(): boolean {
    return this.connected && this.redis !== null;
  }

  // ===========================================
  // 基础缓存操作
  // ===========================================

  async get<T>(key: string): Promise<T | null> {
    if (!this.connected || !this.redis) {
      return memoryStore.get<T>(key);
    }

    try {
      const value = await this.redis.get(key);
      if (value === null) {
        memoryStore.get<T>(key); // 更新 L1 统计
        return null;
      }

      // 写入 L1 缓存
      const ttl = await this.redis.ttl(key);
      if (ttl > 0) {
        memoryStore.set(key, JSON.parse(value), ttl);
      }

      return JSON.parse(value) as T;
    } catch (error) {
      logger.error({ error, key }, 'Cache get error');
      return memoryStore.get<T>(key);
    }
  }

  async set(key: string, value: unknown, options: CacheOptions = {}): Promise<void> {
    const { ttl = 300 } = options;

    // 写入 L1 缓存
    memoryStore.set(key, value, ttl);

    if (!this.connected || !this.redis) {
      return;
    }

    try {
      const serialized = JSON.stringify(value);
      if (ttl > 0) {
        await this.redis.setex(key, ttl, serialized);
      } else {
        await this.redis.set(key, serialized);
      }
    } catch (error) {
      logger.error({ error, key }, 'Cache set error');
    }
  }

  async del(key: string): Promise<void> {
    memoryStore.delete(key);

    if (!this.connected || !this.redis) {
      return;
    }

    try {
      await this.redis.del(key);
    } catch (error) {
      logger.error({ error, key }, 'Cache del error');
    }
  }

  async has(key: string): Promise<boolean> {
    if (memoryStore.has(key)) {
      return true;
    }

    if (!this.connected || !this.redis) {
      return false;
    }

    try {
      return (await this.redis.exists(key)) === 1;
    } catch {
      return false;
    }
  }

  async clear(): Promise<void> {
    memoryStore.clear();

    if (!this.connected || !this.redis) {
      return;
    }

    try {
      await this.redis.flushdb();
    } catch (error) {
      logger.error({ error }, 'Cache clear error');
    }
  }

  // ===========================================
  // 高级缓存操作
  // ===========================================

  /**
   * 获取或设置 (如果不存在则设置)
   */
  async getOrSet<T>(
    key: string,
    fetchFn: () => Promise<T>,
    options: CacheOptions = {}
  ): Promise<T> {
    const cached = await this.get<T>(key);
    if (cached !== null) {
      return cached;
    }

    const value = await fetchFn();
    await this.set(key, value, options);
    return value;
  }

  /**
   * 批量获取
   */
  async mget<T>(keys: string[]): Promise<(T | null)[]> {
    if (!this.connected || !this.redis) {
      return keys.map((key) => memoryStore.get<T>(key));
    }

    try {
      const values = await this.redis.mget(...keys);
      return values.map((value, index) => {
        if (value === null) {
          memoryStore.get<T>(keys[index]); // 更新统计
          return null;
        }
        return JSON.parse(value) as T;
      });
    } catch (error) {
      logger.error({ error }, 'Cache mget error');
      return keys.map((key) => memoryStore.get<T>(key));
    }
  }

  /**
   * 批量设置
   */
  async mset(items: Record<string, unknown>, ttl?: number): Promise<void> {
    // 批量写入 L1
    for (const [key, value] of Object.entries(items)) {
      memoryStore.set(key, value, ttl);
    }

    if (!this.connected || !this.redis) {
      return;
    }

    try {
      const pipeline = this.redis.pipeline();
      for (const [key, value] of Object.entries(items)) {
        const serialized = JSON.stringify(value);
        if (ttl && ttl > 0) {
          pipeline.setex(key, ttl, serialized);
        } else {
          pipeline.set(key, serialized);
        }
      }
      await pipeline.exec();
    } catch (error) {
      logger.error({ error }, 'Cache mset error');
    }
  }

  /**
   * 增量/减量
   */
  async incr(key: string, amount = 1): Promise<number> {
    memoryStore.delete(key); // 清除 L1 缓存

    if (!this.connected || !this.redis) {
      // Fallback: 使用内存存储
      const current = memoryStore.get<number>(key) || 0;
      const newValue = current + amount;
      memoryStore.set(key, newValue, 86400);
      return newValue;
    }

    try {
      return await this.redis.incrby(key, amount);
    } catch (error) {
      logger.error({ error, key }, 'Cache incr error');
      const current = memoryStore.get<number>(key) || 0;
      return current + amount;
    }
  }

  /**
   * 设置过期时间
   */
  async expire(key: string, ttl: number): Promise<void> {
    const item = memoryStore.get(key);
    if (item !== null) {
      memoryStore.set(key, item, ttl);
    }

    if (!this.connected || !this.redis) {
      return;
    }

    try {
      await this.redis.expire(key, ttl);
    } catch (error) {
      logger.error({ error, key }, 'Cache expire error');
    }
  }

  /**
   * 获取 TTL
   */
  async ttl(key: string): Promise<number> {
    if (!this.connected || !this.redis) {
      const item = memoryStore.get(key);
      if (item === null) return -2;
      return -1; // 内存缓存不支持 TTL 查询
    }

    try {
      return await this.redis.ttl(key);
    } catch {
      return -2;
    }
  }

  /**
   * 按模式删除
   */
  async delByPattern(pattern: string): Promise<number> {
    let deleted = 0;

    // 清除 L1
    const memoryKeys = memoryStore.keys();
    for (const key of memoryKeys) {
      if (matchPattern(key, pattern)) {
        memoryStore.delete(key);
        deleted++;
      }
    }

    // 清除 Redis
    if (this.connected && this.redis) {
      try {
        const keys = await this.redis.keys(pattern);
        if (keys.length > 0) {
          deleted += await this.redis.del(...keys);
        }
      } catch (error) {
        logger.error({ error, pattern }, 'Cache delByPattern error');
      }
    }

    return deleted;
  }

  // ===========================================
  // 分布式锁
  // ===========================================

  async acquireLock(
    resource: string,
    options: LockOptions = {}
  ): Promise<string | null> {
    if (!this.lock || !this.connected) {
      // 返回一个简单的内存锁
      const lockKey = `memory_lock:${resource}`;
      if (memoryStore.has(lockKey)) {
        return null;
      }
      memoryStore.set(lockKey, true, { ttl: options.ttl || 30 } as unknown as number);
      return lockKey;
    }

    return this.lock.acquire(resource, options);
  }

  async releaseLock(resource: string, lockValue: string): Promise<boolean> {
    if (!this.lock || !this.connected) {
      const lockKey = `memory_lock:${resource}`;
      memoryStore.delete(lockKey);
      return true;
    }

    return this.lock.release(resource, lockValue);
  }

  async extendLock(
    resource: string,
    lockValue: string,
    ttl: number
  ): Promise<boolean> {
    if (!this.lock || !this.connected) {
      return false;
    }

    return this.lock.extend(resource, lockValue, ttl);
  }

  /**
   * 使用锁执行函数
   */
  async withLock<T>(
    resource: string,
    fn: () => Promise<T>,
    options: LockOptions = {}
  ): Promise<T> {
    const lockValue = await this.acquireLock(resource, options);
    if (!lockValue) {
      throw new Error(`Failed to acquire lock for resource: ${resource}`);
    }

    try {
      return await fn();
    } finally {
      await this.releaseLock(resource, lockValue);
    }
  }

  // ===========================================
  // 统计信息
  // ===========================================

  getStats(): CacheStats {
    const memoryStats = memoryStore.getStats();
    const total = memoryStats.hits + memoryStats.misses;

    const stats: CacheStats = {
      hits: memoryStats.hits,
      misses: memoryStats.misses,
      hitRate: total > 0 ? (memoryStats.hits / total) * 100 : 0,
      keys: memoryStats.keys,
    };

    if (this.connected && this.redis) {
      try {
        const info = this.redis.info('memory');
        stats.redis = {
          connected: true,
          keys: 0,
          memory: 'unknown',
        };
      } catch {
        stats.redis = {
          connected: false,
          keys: 0,
          memory: 'unknown',
        };
      }
    }

    return stats;
  }
}

// 辅助函数
function matchPattern(key: string, pattern: string): boolean {
  const regex = new RegExp('^' + pattern.replace(/\*/g, '.*').replace(/\?/g, '.') + '$');
  return regex.test(key);
}

// ===========================================
// 导出单例
// ===========================================

export const memoryStore = new MemoryStore();
export const cache = new CacheClient();
export const cacheBatch = new CacheBatch();

// 便捷函数
export async function getCache<T>(key: string): Promise<T | null> {
  return cache.get<T>(key);
}

export async function setCache(
  key: string,
  value: unknown,
  options: CacheOptions = {}
): Promise<void> {
  return cache.set(key, value, options);
}

export async function delCache(key: string): Promise<void> {
  return cache.del(key);
}

export async function clearCache(): Promise<void> {
  return cache.clear();
}

export function getCacheStats(): CacheStats {
  return cache.getStats();
}

// 带缓存的函数包装
export async function withCache<T>(
  key: string,
  fn: () => Promise<T>,
  options: CacheOptions = {}
): Promise<T> {
  return cache.getOrSet(key, fn, options);
}

// ===========================================
// 定期清理
// ===========================================

let cleanupInterval: NodeJS.Timeout | null = null;

export function startCacheCleanup(intervalMs = 60000): void {
  if (cleanupInterval) return;

  cleanupInterval = setInterval(() => {
    const cleaned = memoryStore.cleanup();
    if (cleaned > 0) {
      logger.debug({ cleaned }, 'Memory cache cleanup completed');
    }
  }, intervalMs);
}

export function stopCacheCleanup(): void {
  if (cleanupInterval) {
    clearInterval(cleanupInterval);
    cleanupInterval = null;
  }
}
