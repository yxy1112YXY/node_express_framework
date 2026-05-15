import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '@/config/env';
import { UnauthorizedError, ForbiddenError } from '@/common/utils/app-error';
import { JwtPayload, UserRole } from '@/types';
import prisma from '@/database/prisma';

/**
 * 认证中间件
 * 验证 JWT Token 并加载用户信息
 */
export function authenticate(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  try {
    const token = extractToken(req);
    
    if (!token) {
      throw new UnauthorizedError('未提供认证令牌');
    }

    // 验证 Token
    const decoded = jwt.verify(token, config.jwt.secret) as JwtPayload;

    // 可选：验证用户是否仍存在且状态正常
    // 这里可以添加数据库查询验证
    
    // 将用户信息挂载到请求对象
    req.user = decoded as any;
    req.isAuthenticated = true;

    next();
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      next(new UnauthorizedError('令牌已过期', 'TOKEN_EXPIRED'));
    } else if (error instanceof jwt.JsonWebTokenError) {
      next(new UnauthorizedError('无效的令牌', 'TOKEN_INVALID'));
    } else {
      next(error);
    }
  }
}

/**
 * 角色授权中间件
 * 检查用户是否具有所需角色
 */
export function authorize(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      return next(new UnauthorizedError('未认证'));
    }

    const userRole = req.user.role as UserRole;

    // SUPER_ADMIN 拥有所有权限
    if (userRole === 'SUPER_ADMIN') {
      return next();
    }

    if (!allowedRoles.includes(userRole)) {
      return next(new ForbiddenError('权限不足'));
    }

    next();
  };
}

/**
 * 可选认证中间件
 * 如果提供 Token 则验证，不提供也允许通过
 */
export function optionalAuth(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  const token = extractToken(req);
  
  if (!token) {
    return next();
  }

  try {
    const decoded = jwt.verify(token, config.jwt.secret) as JwtPayload;
    req.user = decoded as any;
    req.isAuthenticated = true;
  } catch {
    // Token 无效但不影响请求
  }

  next();
}

/**
 * 从请求头提取 Token
 */
function extractToken(req: Request): string | null {
  // 1. 从 Authorization 头提取
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    return authHeader.slice(7);
  }

  // 2. 从 Cookie 提取
  if (req.cookies?.accessToken) {
    return req.cookies.accessToken;
  }

  // 3. 从查询参数提取 (不推荐，仅用于特殊场景)
  if (req.query?.accessToken) {
    return req.query.accessToken as string;
  }

  return null;
}

/**
 * 生成访问令牌
 */
export function generateAccessToken(user: {
  id: string;
  email: string;
  role: string;
}): string {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      role: user.role,
    },
    config.jwt.secret,
    { expiresIn: config.jwt.expiresIn }
  );
}

/**
 * 生成刷新令牌
 */
export function generateRefreshToken(userId: string): string {
  return jwt.sign(
    {
      sub: userId,
      type: 'refresh',
    },
    config.jwt.refreshSecret,
    { expiresIn: config.jwt.refreshExpiresIn }
  );
}

/**
 * 验证刷新令牌
 */
export function verifyRefreshToken(token: string): { sub: string } {
  return jwt.verify(token, config.jwt.refreshSecret) as { sub: string };
}
