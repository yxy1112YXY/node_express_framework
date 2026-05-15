import rateLimit from 'express-rate-limit';
import { Request, Response } from 'express';
import { config } from '@/config/env';
import { RateLimitError } from '@/common/utils/app-error';

/**
 * API 速率限制中间件
 * 防止滥用和 DDoS 攻击
 */
export const apiLimiter = rateLimit({
  windowMs: config.rateLimit.windowMs,
  max: config.rateLimit.max,
  standardHeaders: true, // 返回 RateLimit-* 头
  legacyHeaders: false,   // 禁用 X-RateLimit-* 头
  message: (req: Request, res: Response) => {
    res.status(429).json({
      success: false,
      error: {
        code: 'RATE_LIMIT_EXCEEDED',
        message: '请求过于频繁，请稍后再试',
        details: {
          retryAfter: Math.ceil(config.rateLimit.windowMs / 1000),
        },
      },
    });
  },
  keyGenerator: (req: Request): string => {
    // 基于 IP 和用户 ID 的复合键
    const ip = req.ip || 'unknown';
    const userId = req.user?.id || '';
    return userId ? `${ip}:${userId}` : ip;
  },
  skip: (req: Request): boolean => {
    // 跳过健康检查
    return req.path === '/health' || req.path === '/ping';
  },
});

/**
 * 登录速率限制
 * 防止暴力破解
 */
export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 分钟
  max: 5, // 最多 5 次尝试
  standardHeaders: true,
  legacyHeaders: false,
  message: (req: Request, res: Response) => {
    res.status(429).json({
      success: false,
      error: {
        code: 'RATE_LIMIT_EXCEEDED',
        message: '登录尝试次数过多，请 15 分钟后再试',
      },
    });
  },
  keyGenerator: (req: Request): string => {
    return `login:${req.ip}:${req.body?.email || 'unknown'}`;
  },
});

/**
 * 注册速率限制
 */
export const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 小时
  max: 3, // 最多 3 次注册
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: 'RATE_LIMIT_EXCEEDED',
      message: '注册过于频繁，请稍后再试',
    },
  },
  keyGenerator: (req: Request): string => {
    return `register:${req.ip}`;
  },
});
