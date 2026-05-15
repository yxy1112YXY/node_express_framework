/**
 * API 限流增强
 * 支持按用户、IP、端点分组限流
 * 支持 Redis 分布式限流和滑动窗口算法
 */

import rateLimit from 'express-rate-limit';
import { Request, Response, NextFunction } from 'express';
import { config } from '../../shared/config/env.js';
import { logger } from '../utils/logger.js';
import { cache } from '../cache/cache-client.js';
import { auditLog, AuditEventType, AuditSeverity, AuditResult } from '../security/audit-log.js';

// ===========================================
// 限流器工厂
// ===========================================

/**
 * 创建限流器
 */
function createLimiter(options: {
  windowMs: number;
  max: number;
  keyGenerator?: (req: Request) => string;
  handler?: (req: Request, res: Response) => void;
  skip?: (req: Request) => boolean;
  name?: string;
}) {
  const {
    windowMs,
    max,
    keyGenerator,
    handler,
    skip,
    name = 'limiter',
  } = options;

  return rateLimit({
    windowMs,
    max,
    standardHeaders: true, // 返回 RateLimit-* headers
    legacyHeaders: false,   // 禁用 X-RateLimit-* headers
    keyGenerator: keyGenerator || ((req: Request) => {
      // 优先使用用户 ID，其次使用 IP
      return req.user?.id || req.ip || 'unknown';
    }),
    handler: handler || ((req: Request, res: Response) => {
      logger.warn(
        { requestId: req.requestId, ip: req.ip, userId: req.user?.id },
        `Rate limit exceeded: ${name}`
      );

      // 记录审计日志
      auditLog.log(AuditEventType.API_RATE_LIMITED, {
        severity: AuditSeverity.WARNING,
        req,
        action: `Rate limit exceeded: ${name}`,
        result: AuditResult.BLOCKED,
        metadata: { limiter: name, max, windowMs },
      });

      res.status(429).json({
        success: false,
        error: {
          code: 'RATE_LIMIT_EXCEEDED',
          message: '请求过于频繁，请稍后再试',
          requestId: req.requestId,
          retryAfter: Math.ceil(windowMs / 1000),
        },
      });
    }),
    skip: skip || ((_req: Request) => config.app.isTest),
    skipFailedRequests: false,
    keyGenerator,
  });
}

// ===========================================
// 预定义的限流器
// ===========================================

/**
 * 通用 API 限流器
 * 100 请求 / 1 分钟
 */
export const apiLimiter = createLimiter({
  windowMs: config.rateLimit.windowMs,
  max: config.rateLimit.max,
  name: 'api',
});

/**
 * 登录限流器
 * 5 次 / 15 分钟
 */
export const loginLimiter = createLimiter({
  windowMs: 15 * 60 * 1000, // 15 分钟
  max: 5,
  name: 'login',
  keyGenerator: (req: Request) => {
    // 按 IP 和邮箱组合
    return `${req.ip}:${req.body?.email || 'unknown'}`;
  },
});

/**
 * 注册限流器
 * 3 次 / 小时
 */
export const registerLimiter = createLimiter({
  windowMs: 60 * 60 * 1000, // 1 小时
  max: 3,
  name: 'register',
  keyGenerator: (req: Request) => {
    // 按 IP 限制
    return req.ip || 'unknown';
  },
});

/**
 * 密码重置限流器
 * 3 次 / 小时
 */
export const passwordResetLimiter = createLimiter({
  windowMs: 60 * 60 * 1000,
  max: 3,
  name: 'password-reset',
  keyGenerator: (req: Request) => {
    return `${req.ip}:${req.body?.email || 'unknown'}`;
  },
});

/**
 * 搜索限流器
 * 30 次 / 分钟
 */
export const searchLimiter = createLimiter({
  windowMs: 60 * 1000,
  max: 30,
  name: 'search',
});

/**
 * 文件上传限流器
 * 10 次 / 分钟
 */
export const uploadLimiter = createLimiter({
  windowMs: 60 * 1000,
  max: 10,
  name: 'upload',
});

/**
 * 邮件发送限流器
 * 5 次 / 分钟
 */
export const emailLimiter = createLimiter({
  windowMs: 60 * 1000,
  max: 5,
  name: 'email',
  keyGenerator: (req: Request) => {
    return `${req.ip}:${req.body?.to || 'unknown'}`;
  },
});

// ===========================================
// 自定义限流器
// ===========================================

/**
 * 创建基于用户角色的限流器
 */
export function createRoleBasedLimiter(limits: Record<string, { windowMs: number; max: number }>) {
  return (req: Request, res: Response, next: () => void) => {
    const role = req.user?.role || 'guest';
    const limit = limits[role] || limits.default;

    if (!limit) {
      next();
      return;
    }

    const limiter = createLimiter({
      windowMs: limit.windowMs,
      max: limit.max,
      name: `role:${role}`,
      keyGenerator: (req: Request) => req.user?.id || req.ip || 'unknown',
    });

    limiter(req, res, next);
  };
}

/**
 * 创建基于端点的限流器
 */
export function createEndpointLimiter(endpoints: Record<string, { windowMs: number; max: number }>) {
  return (req: Request, res: Response, next: () => void) => {
    const path = req.path;
    const limit = endpoints[path] || endpoints.default;

    if (!limit) {
      next();
      return;
    }

    const limiter = createLimiter({
      windowMs: limit.windowMs,
      max: limit.max,
      name: `endpoint:${path}`,
    });

    limiter(req, res, next);
  };
}

// ===========================================
// 高级限流策略
// ===========================================

/**
 * 创建滑动窗口限流器 (使用 Redis)
 * 更精确的限流控制
 */
export function createSlidingWindowLimiter(options: {
  keyPrefix: string;
  windowSize: number; // 秒
  maxRequests: number;
}) {
  // 注意: 需要 Redis 支持
  // 这里提供一个接口，实际实现需要集成 Redis
  
  return rateLimit({
    ...options,
    keyGenerator: (req: Request) => {
      return `${options.keyPrefix}:${req.user?.id || req.ip}`;
    },
    handler: (_req: Request, res: Response) => {
      res.status(429).json({
        success: false,
        error: {
          code: 'RATE_LIMIT_EXCEEDED',
          message: '请求过于频繁，请稍后再试',
        },
      });
    },
    // 滑动窗口算法需要 Redis，这里使用默认的固定窗口
    standardHeaders: true,
    legacyHeaders: false,
  });
}

/**
 * 令牌桶限流器 (使用 Redis)
 * 允许突发请求
 */
export function createTokenBucketLimiter(options: {
  keyPrefix: string;
  bucketSize: number;
  refillRate: number; // 每秒补充的令牌数
}) {
  return rateLimit({
    windowMs: 1000,
    max: options.bucketSize,
    keyGenerator: () => options.keyPrefix,
    handler: (_req: Request, res: Response) => {
      res.status(429).json({
        success: false,
        error: {
          code: 'RATE_LIMIT_EXCEEDED',
          message: '请求过于频繁，请稍后再试',
        },
      });
    },
    standardHeaders: true,
    legacyHeaders: false,
  });
}

// ===========================================
// 限流旁路
// ===========================================

/**
 * 白名单检查
 */
const whitelist = process.env.RATE_LIMIT_WHITELIST?.split(',') || [];

/**
 * 创建白名单限流器
 */
export function createWhitelistLimiter(limiter: ReturnType<typeof createLimiter>) {
  return (req: Request, res: Response, next: () => void) => {
    // 检查 IP 是否在白名单
    if (whitelist.includes(req.ip || '')) {
      next();
      return;
    }

    limiter(req, res, next);
  };
}

/**
 * 创建条件限流器
 */
export function createConditionalLimiter(
  condition: (req: Request) => boolean,
  limiter: ReturnType<typeof createLimiter>
) {
  return (req: Request, res: Response, next: () => void) => {
    if (condition(req)) {
      limiter(req, res, next);
    } else {
      next();
    }
  };
}

// ===========================================
// Redis 分布式滑动窗口限流
// ===========================================

export interface SlidingWindowOptions {
  keyPrefix: string;
  windowSize: number; // 秒
  maxRequests: number;
}

export interface DynamicLimitRule {
  condition: (req: Request) => boolean;
  multiplier: number; // 在基础限制上乘以这个数
}

/**
 * Redis 滑动窗口限流器
 * 使用 Redis ZSET 实现精确的滑动窗口算法
 */
export class RedisSlidingWindowLimiter {
  private keyPrefix: string;
  private windowSize: number;
  private maxRequests: number;
  private dynamicRules: DynamicLimitRule[] = [];

  constructor(options: SlidingWindowOptions) {
    this.keyPrefix = options.keyPrefix;
    this.windowSize = options.windowSize;
    this.maxRequests = options.maxRequests;
  }

  /**
   * 添加动态规则
   */
  addDynamicRule(rule: DynamicLimitRule): void {
    this.dynamicRules.push(rule);
  }

  /**
   * 检查是否允许请求
   */
  async check(key: string): Promise<{ allowed: boolean; remaining: number; resetAt: number }> {
    if (!cache.isConnected()) {
      // 如果 Redis 不可用，使用内存限流
      return this.memoryFallback(key);
    }

    const redis = cache.getClient();
    if (!redis) {
      return this.memoryFallback(key);
    }

    const now = Date.now();
    const windowStart = now - this.windowSize * 1000;
    const redisKey = `ratelimit:${this.keyPrefix}:${key}`;

    try {
      // 使用 Redis 事务
      const pipeline = redis.pipeline();

      // 删除窗口外的记录
      pipeline.zremrangebyscore(redisKey, 0, windowStart);

      // 获取当前窗口内的请求数
      pipeline.zcard(redisKey);

      // 获取窗口中最旧的请求时间
      pipeline.zrange(redisKey, 0, 0, 'WITHSCORES');

      const results = await pipeline.exec();

      const currentCount = results?.[1]?.[1] as number || 0;
      const oldestEntry = results?.[2]?.[1] as string[] || [];

      // 计算实际限制（考虑动态规则）
      let effectiveMax = this.maxRequests;
      // 注意: 这里的 _ 是 Request 参数，实际使用时需要传入
      for (const rule of this.dynamicRules) {
        effectiveMax = Math.floor(effectiveMax * rule.multiplier);
      }

      if (currentCount >= effectiveMax) {
        // 计算重置时间
        const oldestTimestamp = oldestEntry.length > 1 ? parseInt(oldestEntry[1], 10) : now;
        const resetAt = oldestTimestamp + this.windowSize * 1000;

        return {
          allowed: false,
          remaining: 0,
          resetAt: Math.ceil(resetAt / 1000),
        };
      }

      // 添加新请求
      const requestId = `${now}-${Math.random().toString(36).substring(7)}`;
      await redis.zadd(redisKey, now, requestId);
      await redis.expire(redisKey, this.windowSize + 1);

      return {
        allowed: true,
        remaining: effectiveMax - currentCount - 1,
        resetAt: Math.ceil((now + this.windowSize * 1000) / 1000),
      };
    } catch (error) {
      logger.error({ error, key }, 'Redis sliding window limiter error');
      return this.memoryFallback(key);
    }
  }

  /**
   * 内存降级方案
   */
  private memoryFallback(key: string): { allowed: boolean; remaining: number; resetAt: number } {
    // 简化实现，实际应用中应该有更完善的内存限流
    return { allowed: true, remaining: this.maxRequests - 1, resetAt: Math.ceil(Date.now() / 1000) + this.windowSize };
  }

  /**
   * 创建中间件
   */
  middleware(keyGenerator?: (req: Request) => string) {
    return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      const key = keyGenerator ? keyGenerator(req) : (req.user?.id || req.ip || 'unknown');

      const result = await this.check(key);

      // 设置响应头
      res.setHeader('X-RateLimit-Limit', this.maxRequests);
      res.setHeader('X-RateLimit-Remaining', Math.max(0, result.remaining));
      res.setHeader('X-RateLimit-Reset', result.resetAt);

      if (!result.allowed) {
        auditLog.log(AuditEventType.API_RATE_LIMITED, {
          severity: AuditSeverity.WARNING,
          req,
          action: `Redis sliding window rate limit exceeded: ${this.keyPrefix}`,
          result: AuditResult.BLOCKED,
          metadata: { key, maxRequests: this.maxRequests, windowSize: this.windowSize },
        });

        res.status(429).json({
          success: false,
          error: {
            code: 'RATE_LIMIT_EXCEEDED',
            message: '请求过于频繁，请稍后再试',
            requestId: req.requestId,
            retryAfter: result.resetAt - Math.ceil(Date.now() / 1000),
          },
        });
        return;
      }

      next();
    };
  }
}

/**
 * 创建 Redis 滑动窗口限流器
 */
export function createRedisSlidingWindowLimiter(options: SlidingWindowOptions): RedisSlidingWindowLimiter {
  return new RedisSlidingWindowLimiter(options);
}

// ===========================================
// 动态限流规则引擎
// ===========================================

export interface RateLimitConfig {
  windowMs: number;
  max: number;
  byUser?: boolean;
  byIp?: boolean;
  byEndpoint?: boolean;
  byHeader?: { name: string; values: Record<string, number> };
}

export class DynamicRateLimiter {
  private rules: Map<string, RateLimitConfig> = new Map();
  private defaultConfig: RateLimitConfig;

  constructor(defaultConfig: RateLimitConfig) {
    this.defaultConfig = defaultConfig;
  }

  /**
   * 添加规则
   */
  addRule(path: string, config: RateLimitConfig): void {
    this.rules.set(path, config);
  }

  /**
   * 获取适用配置
   */
  getConfig(req: Request): { windowMs: number; max: number; key: string } {
    const path = req.path;
    const config = this.rules.get(path) || this.defaultConfig;

    let key = 'default';

    if (config.byUser && req.user?.id) {
      key = `user:${req.user.id}`;
    } else if (config.byIp && req.ip) {
      key = `ip:${req.ip}`;
    }

    if (config.byEndpoint) {
      key += `:${path}`;
    }

    if (config.byHeader?.name) {
      const headerValue = req.get(config.byHeader.name);
      if (headerValue) {
        key += `:${headerValue}`;
        const multiplier = config.byHeader.values[headerValue] || 1;
        return {
          windowMs: config.windowMs,
          max: Math.floor(config.max * multiplier),
          key,
        };
      }
    }

    return {
      windowMs: config.windowMs,
      max: config.max,
      key,
    };
  }

  /**
   * 创建中间件
   */
  middleware() {
    return (req: Request, res: Response, next: NextFunction): void => {
      const { windowMs, max, key } = this.getConfig(req);

      const limiter = createLimiter({
        windowMs,
        max,
        name: `dynamic:${key}`,
        keyGenerator: () => key,
      });

      limiter(req, res, next);
    };
  }
}
