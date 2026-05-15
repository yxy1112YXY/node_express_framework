/**
 * 认证模块 - 完整的 JWT + Refresh Token 实现
 */

import { Router, Request, Response } from 'express';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { v4 as uuidv4 } from 'uuid';
import { config } from '../../shared/config/env.js';
import { prisma } from '../../shared/database/prisma.js';
import { AppError } from '../../shared/core/errors/app-error.js';
import { asyncHandler } from '../../shared/core/errors/error-handler.js';
import { validate } from '../../shared/core/middleware/validate.middleware.js';
import { authMiddleware, requireRole } from '../../shared/core/middleware/auth.middleware.js';
import { z } from 'zod';
import { logger } from '../../shared/core/utils/logger.js';

const router = Router();

// ===========================================
// DTO Schema 定义
// ===========================================
const registerSchema = z.object({
  email: z.string().email('无效的邮箱格式'),
  username: z.string().min(3, '用户名至少3个字符').max(20, '用户名最多20个字符'),
  password: z.string().min(8, '密码至少8个字符').max(100, '密码最多100个字符'),
  name: z.string().min(1).max(100).optional(),
});

const loginSchema = z.object({
  email: z.string().email('无效的邮箱格式'),
  password: z.string().min(1, '密码不能为空'),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(1, 'Refresh Token 不能为空'),
});

const changePasswordSchema = z.object({
  oldPassword: z.string().min(1, '旧密码不能为空'),
  newPassword: z.string().min(8, '新密码至少8个字符').max(100),
});

// ===========================================
// 类型定义
// ===========================================
interface TokenPayload {
  userId: string;
  email: string;
  role: string;
}

interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

// ===========================================
// 工具函数
// ===========================================

/**
 * 生成 JWT Access Token
 */
function generateAccessToken(payload: TokenPayload): string {
  return jwt.sign(payload, config.jwt.secret, {
    expiresIn: config.jwt.expiresIn,
    issuer: 'express-enterprise',
    audience: 'express-api',
  });
}

/**
 * 生成 Refresh Token
 */
function generateRefreshToken(payload: TokenPayload): string {
  return jwt.sign(
    { ...payload, type: 'refresh', jti: uuidv4() },
    config.jwt.refreshSecret,
    {
      expiresIn: config.jwt.refreshExpiresIn,
      issuer: 'express-enterprise',
      audience: 'express-api',
    }
  );
}

/**
 * 生成认证令牌
 */
function generateAuthTokens(user: { id: string; email: string; role: string }): AuthTokens {
  const payload: TokenPayload = {
    userId: user.id,
    email: user.email,
    role: user.role,
  };

  return {
    accessToken: generateAccessToken(payload),
    refreshToken: generateRefreshToken(payload),
    expiresIn: 15 * 60, // 15 分钟
  };
}

/**
 * 验证 Refresh Token 并返回 payload
 */
function verifyRefreshToken(token: string): TokenPayload {
  try {
    const payload = jwt.verify(token, config.jwt.refreshSecret, {
      issuer: 'express-enterprise',
      audience: 'express-api',
    }) as jwt.JwtPayload & TokenPayload;

    if (payload.type !== 'refresh') {
      throw new Error('Invalid token type');
    }

    return {
      userId: payload.userId,
      email: payload.email,
      role: payload.role,
    };
  } catch {
    throw AppError.unauthorized('Refresh Token 无效或已过期');
  }
}

/**
 * 哈希密码
 */
async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, config.security.bcryptRounds);
}

/**
 * 验证密码
 */
async function verifyPassword(password: string, hashedPassword: string): Promise<boolean> {
  return bcrypt.compare(password, hashedPassword);
}

// ===========================================
// API 路由
// ===========================================

/**
 * POST /api/v1/auth/register
 * 用户注册
 */
router.post(
  '/register',
  validate(registerSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const { email, username, password, name } = req.body;

    // 检查邮箱是否已存在
    const existingUser = await prisma.user.findFirst({
      where: {
        OR: [{ email }, { username }],
        deletedAt: null,
      },
    });

    if (existingUser) {
      throw AppError.conflict('邮箱或用户名已存在');
    }

    // 创建用户
    const hashedPassword = await hashPassword(password);
    const user = await prisma.user.create({
      data: {
        email,
        username,
        password: hashedPassword,
        name,
        role: 'USER',
        status: 'ACTIVE',
      },
      select: {
        id: true,
        email: true,
        username: true,
        name: true,
        role: true,
        status: true,
        createdAt: true,
      },
    });

    // 生成令牌
    const tokens = generateAuthTokens(user);

    // 保存 Refresh Token
    await prisma.user.update({
      where: { id: user.id },
      data: { refreshToken: tokens.refreshToken },
    });

    logger.info({ userId: user.id, email: user.email }, 'User registered');

    res.status(201).json({
      success: true,
      data: {
        user,
        ...tokens,
      },
    });
  })
);

/**
 * POST /api/v1/auth/login
 * 用户登录
 */
router.post(
  '/login',
  validate(loginSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const { email, password } = req.body;

    // 查找用户
    const user = await prisma.user.findFirst({
      where: {
        email,
        deletedAt: null,
      },
    });

    if (!user) {
      throw AppError.unauthorized('邮箱或密码错误');
    }

    // 检查账户锁定
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      const remainingMinutes = Math.ceil(
        (user.lockedUntil.getTime() - Date.now()) / 60000
      );
      throw AppError.forbidden(`账户已锁定，请在 ${remainingMinutes} 分钟后重试`);
    }

    // 验证密码
    const isValidPassword = await verifyPassword(password, user.password);
    
    if (!isValidPassword) {
      // 更新登录尝试次数
      const attempts = user.loginAttempts + 1;
      const updateData: { loginAttempts: number; lockedUntil?: Date } = {
        loginAttempts: attempts,
      };

      // 5 次失败后锁定 30 分钟
      if (attempts >= 5) {
        updateData.lockedUntil = new Date(Date.now() + 30 * 60 * 1000);
        logger.warn({ userId: user.id, email: user.email }, 'Account locked due to failed attempts');
      }

      await prisma.user.update({
        where: { id: user.id },
        data: updateData,
      });

      throw AppError.unauthorized('邮箱或密码错误');
    }

    // 重置登录尝试次数
    await prisma.user.update({
      where: { id: user.id },
      data: {
        loginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: new Date(),
      },
    });

    // 生成令牌
    const tokens = generateAuthTokens(user);

    // 保存 Refresh Token
    await prisma.user.update({
      where: { id: user.id },
      data: { refreshToken: tokens.refreshToken },
    });

    logger.info({ userId: user.id, email: user.email }, 'User logged in');

    res.json({
      success: true,
      data: {
        user: {
          id: user.id,
          email: user.email,
          username: user.username,
          name: user.name,
          role: user.role,
          status: user.status,
          avatar: user.avatar,
        },
        ...tokens,
      },
    });
  })
);

/**
 * POST /api/v1/auth/refresh
 * 刷新 Access Token
 */
router.post(
  '/refresh',
  validate(refreshSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const { refreshToken } = req.body;

    // 验证 Refresh Token
    const payload = verifyRefreshToken(refreshToken);

    // 查找用户并验证 token
    const user = await prisma.user.findFirst({
      where: {
        id: payload.userId,
        refreshToken,
        deletedAt: null,
        status: 'ACTIVE',
      },
    });

    if (!user) {
      throw AppError.unauthorized('Refresh Token 无效或已失效');
    }

    // 生成新令牌
    const tokens = generateAuthTokens(user);

    // 更新 Refresh Token
    await prisma.user.update({
      where: { id: user.id },
      data: { refreshToken: tokens.refreshToken },
    });

    logger.debug({ userId: user.id }, 'Token refreshed');

    res.json({
      success: true,
      data: tokens,
    });
  })
);

/**
 * POST /api/v1/auth/logout
 * 用户登出
 */
router.post(
  '/logout',
  authMiddleware,
  asyncHandler(async (req: Request, res: Response) => {
    const userId = req.user!.id;

    // 清除 Refresh Token
    await prisma.user.update({
      where: { id: userId },
      data: { refreshToken: null },
    });

    logger.info({ userId }, 'User logged out');

    res.json({
      success: true,
      data: { message: '登出成功' },
    });
  })
);

/**
 * GET /api/v1/auth/me
 * 获取当前用户信息
 */
router.get(
  '/me',
  authMiddleware,
  asyncHandler(async (req: Request, res: Response) => {
    const userId = req.user!.id;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        username: true,
        name: true,
        avatar: true,
        phone: true,
        role: true,
        status: true,
        emailVerified: true,
        lastLoginAt: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!user) {
      throw AppError.notFound('用户不存在');
    }

    res.json({
      success: true,
      data: { user },
    });
  })
);

/**
 * POST /api/v1/auth/change-password
 * 修改密码
 */
router.post(
  '/change-password',
  authMiddleware,
  validate(changePasswordSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const userId = req.user!.id;
    const { oldPassword, newPassword } = req.body;

    // 获取用户
    const user = await prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      throw AppError.notFound('用户不存在');
    }

    // 验证旧密码
    const isValid = await verifyPassword(oldPassword, user.password);
    if (!isValid) {
      throw AppError.badRequest('旧密码错误');
    }

    // 不能与旧密码相同
    const isSamePassword = await verifyPassword(newPassword, user.password);
    if (isSamePassword) {
      throw AppError.badRequest('新密码不能与旧密码相同');
    }

    // 更新密码
    const hashedPassword = await hashPassword(newPassword);
    await prisma.user.update({
      where: { id: userId },
      data: { password: hashedPassword },
    });

    logger.info({ userId }, 'Password changed');

    res.json({
      success: true,
      data: { message: '密码修改成功' },
    });
  })
);

/**
 * POST /api/v1/auth/forgot-password
 * 忘记密码 (发送重置邮件)
 */
router.post(
  '/forgot-password',
  asyncHandler(async (req: Request, res: Response) => {
    const { email } = req.body;

    // 查找用户
    const user = await prisma.user.findFirst({
      where: { email, deletedAt: null },
    });

    // 即使用户不存在也返回成功，防止用户枚举攻击
    if (!user) {
      res.json({
        success: true,
        data: { message: '如果邮箱存在，重置链接已发送' },
      });
      return;
    }

    // TODO: 发送重置邮件
    // 这里生成一个一次性的重置 token
    const resetToken = uuidv4();
    const resetTokenExpiry = new Date(Date.now() + 60 * 60 * 1000); // 1 小时

    await prisma.user.update({
      where: { id: user.id },
      data: {
        // 可以添加 resetToken 字段到数据库
      },
    });

    logger.info({ userId: user.id, email }, 'Password reset requested');

    res.json({
      success: true,
      data: { message: '如果邮箱存在，重置链接已发送' },
    });
  })
);

export default router;
