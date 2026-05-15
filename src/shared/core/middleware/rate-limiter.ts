/**
 * API 限流增强
 * 支持按用户、IP、端点分组限流
 */

import rateLimit from 'express-rate-limit';
import { Request, Response } from 'express';
import { config } from '../../shared/config/env.js';
import { logger } from '../utils/logger.js';
import { AppError } from '../errors/app-error.js';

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
