import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../../config/env.js';
import { TokenError, TokenExpiredError } from '../errors/app-error.js';
import { JwtPayload, UserRole } from '../../types/index.js';
import { logger } from '../utils/logger.js';

/**
 * 认证中间件
 * 验证 JWT Access Token
 */
export function authenticate(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  try {
    const token = extractToken(req);
    
    if (!token) {
      throw new TokenError('未提供认证令牌', 'TOKEN_NOT_PROVIDED');
    }

    // 验证 Token
    const decoded = jwt.verify(token, config.jwt.secret) as JwtPayload;
    
    // 挂载用户信息到请求对象
    req.user = decoded as any;
    req.isAuthenticated = true;

    logger.debug({ userId: decoded.sub }, 'User authenticated');
    next();
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      next(new TokenExpiredError());
    } else if (error instanceof jwt.JsonWebTokenError) {
      next(new TokenError('无效的令牌', 'TOKEN_INVALID'));
    } else {
      next(error);
    }
  }
}

/**
 * 角色授权中间件工厂
 * 创建检查用户角色的中间件
 */
export function authorize(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      return next(new TokenError('未认证', 'TOKEN_NOT_PROVIDED'));
    }

    const userRole = req.user.role as UserRole;

    // SUPER_ADMIN 拥有所有权限
    if (userRole === 'SUPER_ADMIN') {
      return next();
    }

    if (!allowedRoles.includes(userRole)) {
      logger.warn(
        { userId: req.user.id, userRole, requiredRoles: allowedRoles },
        'Authorization failed: insufficient permissions'
      );
      return next(new TokenError('权限不足', 'INSUFFICIENT_PERMISSIONS'));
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
    // Token 无效但不影响请求继续
    logger.debug('Optional auth: invalid token ignored');
  }

  next();
}

// ===========================================
// Token 生成与验证
// ===========================================

/**
 * 生成访问令牌
 */
export function generateAccessToken(payload: {
  id: string;
  email: string;
  role: string;
}): string {
  return jwt.sign(
    {
      sub: payload.id,
      email: payload.email,
      role: payload.role,
    },
    config.jwt.secret,
    {
      expiresIn: config.jwt.expiresIn,
      issuer: config.app.name,
      audience: 'express-enterprise-api',
    }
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
    {
      expiresIn: config.jwt.refreshExpiresIn,
      issuer: config.app.name,
    }
  );
}

/**
 * 验证刷新令牌
 */
export function verifyRefreshToken(token: string): { sub: string } {
  try {
    const decoded = jwt.verify(token, config.jwt.refreshSecret) as {
      sub: string;
      type: string;
    };
    
    if (decoded.type !== 'refresh') {
      throw new TokenError('无效的刷新令牌', 'REFRESH_TOKEN_INVALID');
    }
    
    return { sub: decoded.sub };
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      throw new TokenError('刷新令牌已过期', 'REFRESH_TOKEN_EXPIRED');
    }
    throw new TokenError('无效的刷新令牌', 'REFRESH_TOKEN_INVALID');
  }
}

/**
 * 解码令牌 (不验证)
 */
export function decodeToken(token: string): JwtPayload | null {
  try {
    return jwt.decode(token) as JwtPayload;
  } catch {
    return null;
  }
}

// ===========================================
// 工具函数
// ===========================================

/**
 * 从请求中提取 Token
 */
function extractToken(req: Request): string | null {
  // 1. Authorization Header
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    return authHeader.slice(7);
  }

  // 2. Cookie
  if (req.cookies?.accessToken) {
    return req.cookies.accessToken;
  }

  // 3. Query Parameter (不推荐，仅用于特殊场景)
  if (req.query?.accessToken) {
    return req.query.accessToken as string;
  }

  return null;
}
