/**
 * 权限控制 (RBAC - Role-Based Access Control)
 */

import { Request, Response, NextFunction } from 'express';
import { AppError } from '../errors/app-error.js';
import { logger } from '../utils/logger.js';

// ===========================================
// 角色定义
// ===========================================

export enum Role {
  USER = 'USER',
  ADMIN = 'ADMIN',
  SUPER_ADMIN = 'SUPER_ADMIN',
}

// ===========================================
// 权限定义
// ===========================================

export enum Permission {
  // 用户权限
  USER_READ = 'user:read',
  USER_CREATE = 'user:create',
  USER_UPDATE = 'user:update',
  USER_DELETE = 'user:delete',
  USER_MANAGE = 'user:manage',
  
  // 文章权限
  POST_READ = 'post:read',
  POST_CREATE = 'post:create',
  POST_UPDATE = 'post:update',
  POST_DELETE = 'post:delete',
  POST_PUBLISH = 'post:publish',
  
  // 订单权限
  ORDER_READ = 'order:read',
  ORDER_CREATE = 'order:create',
  ORDER_UPDATE = 'order:update',
  ORDER_CANCEL = 'order:cancel',
  
  // 系统权限
  SYSTEM_CONFIG = 'system:config',
  SYSTEM_LOGS = 'system:logs',
}

// ===========================================
// 角色权限映射
// ===========================================

export const rolePermissions: Record<Role, Permission[]> = {
  [Role.USER]: [
    Permission.USER_READ,
    Permission.POST_READ,
    Permission.ORDER_READ,
    Permission.ORDER_CREATE,
  ],
  [Role.ADMIN]: [
    Permission.USER_READ,
    Permission.USER_UPDATE,
    Permission.POST_READ,
    Permission.POST_CREATE,
    Permission.POST_UPDATE,
    Permission.POST_DELETE,
    Permission.POST_PUBLISH,
    Permission.ORDER_READ,
    Permission.ORDER_UPDATE,
  ],
  [Role.SUPER_ADMIN]: Object.values(Permission),
};

// ===========================================
// 权限检查器
// ===========================================

/**
 * 检查用户是否拥有指定权限
 */
export function hasPermission(role: Role, permission: Permission): boolean {
  const permissions = rolePermissions[role];
  return permissions?.includes(permission) ?? false;
}

/**
 * 检查用户是否拥有所有指定权限
 */
export function hasAllPermissions(role: Role, permissions: Permission[]): boolean {
  return permissions.every((p) => hasPermission(role, p));
}

/**
 * 检查用户是否拥有任一指定权限
 */
export function hasAnyPermission(role: Role, permissions: Permission[]): boolean {
  return permissions.some((p) => hasPermission(role, p));
}

// ===========================================
// 权限装饰器工厂
// ===========================================

/**
 * 创建权限检查中间件
 */
export function requirePermission(permission: Permission) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const user = req.user;
    
    if (!user) {
      next(AppError.unauthorized('请先登录'));
      return;
    }

    if (!hasPermission(user.role as Role, permission)) {
      logger.warn(
        { userId: user.id, role: user.role, permission },
        'Permission denied'
      );
      next(AppError.forbidden('您没有权限执行此操作'));
      return;
    }

    next();
  };
}

/**
 * 创建多权限检查中间件 (需要所有权限)
 */
export function requirePermissions(...permissions: Permission[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const user = req.user;
    
    if (!user) {
      next(AppError.unauthorized('请先登录'));
      return;
    }

    if (!hasAllPermissions(user.role as Role, permissions)) {
      logger.warn(
        { userId: user.id, role: user.role, required: permissions },
        'Permissions denied'
      );
      next(AppError.forbidden('您没有权限执行此操作'));
      return;
    }

    next();
  };
}

/**
 * 创建角色检查中间件
 */
export function requireRole(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const user = req.user;
    
    if (!user) {
      next(AppError.unauthorized('请先登录'));
      return;
    }

    if (!roles.includes(user.role as Role)) {
      logger.warn(
        { userId: user.id, role: user.role, required: roles },
        'Role denied'
      );
      next(AppError.forbidden('您没有权限执行此操作'));
      return;
    }

    next();
  };
}

/**
 * 创建管理员检查中间件
 */
export function requireAdmin(req: Request, _res: Response, next: NextFunction): void {
  const user = req.user;
  
  if (!user) {
    next(AppError.unauthorized('请先登录'));
    return;
  }

  const userRole = user.role as Role;
  
  if (userRole !== Role.ADMIN && userRole !== Role.SUPER_ADMIN) {
    logger.warn(
      { userId: user.id, role: user.role },
      'Admin access denied'
    );
    next(AppError.forbidden('需要管理员权限'));
    return;
  }

  next();
}

/**
 * 创建超级管理员检查中间件
 */
export function requireSuperAdmin(req: Request, _res: Response, next: NextFunction): void {
  const user = req.user;
  
  if (!user) {
    next(AppError.unauthorized('请先登录'));
    return;
  }

  if (user.role !== Role.SUPER_ADMIN) {
    logger.warn(
      { userId: user.id, role: user.role },
      'Super admin access denied'
    );
    next(AppError.forbidden('需要超级管理员权限'));
    return;
  }

  next();
}

// ===========================================
// 资源所有权检查
// ===========================================

/**
 * 创建资源所有权检查中间件
 */
export function requireOwnerOrAdmin(
  getResourceUserId: (req: Request) => Promise<string | null>
) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const user = req.user;
    
    if (!user) {
      next(AppError.unauthorized('请先登录'));
      return;
    }

    const userRole = user.role as Role;

    // 管理员和超级管理员可以访问所有资源
    if (userRole === Role.ADMIN || userRole === Role.SUPER_ADMIN) {
      next();
      return;
    }

    // 检查资源所有权
    try {
      const resourceUserId = await getResourceUserId(req);
      
      if (resourceUserId === null) {
        next(AppError.notFound('资源不存在'));
        return;
      }

      if (resourceUserId !== user.id) {
        logger.warn(
          { userId: user.id, resourceUserId },
          'Resource ownership denied'
        );
        next(AppError.forbidden('您没有权限访问此资源'));
        return;
      }

      next();
    } catch (error) {
      next(AppError.internal('资源检查失败'));
    }
  };
}

// ===========================================
// 权限辅助函数
// ===========================================

/**
 * 获取用户的所有权限
 */
export function getUserPermissions(role: Role): Permission[] {
  return rolePermissions[role] || [];
}

/**
 * 检查是否为基础角色
 */
export function isBaseRole(role: Role): boolean {
  return role === Role.USER;
}

/**
 * 检查是否为管理员角色
 */
export function isAdminRole(role: Role): boolean {
  return role === Role.ADMIN || role === Role.SUPER_ADMIN;
}

/**
 * 检查是否为超级管理员角色
 */
export function isSuperAdminRole(role: Role): boolean {
  return role === Role.SUPER_ADMIN;
}
