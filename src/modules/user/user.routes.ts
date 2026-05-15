import { Router } from 'express';
import { userController } from './user.controller';
import { authenticate, authorize } from '@/common/middlewares/auth.middleware';
import { validateBody, validateQuery, validateParams } from '@/common/middlewares/validate.middleware';
import { loginLimiter, registerLimiter } from '@/common/middlewares/rateLimit.middleware';
import {
  createUserSchema,
  loginSchema,
  updateUserSchema,
  updatePasswordSchema,
  refreshTokenSchema,
  paginationSchema,
  idParamSchema,
} from './user.types';
import { UserRole } from './user.types';

const router = Router();

/**
 * 公开路由
 */

// 注册
router.post(
  '/register',
  registerLimiter,
  validateBody(createUserSchema),
  userController.register
);

// 登录
router.post(
  '/login',
  loginLimiter,
  validateBody(loginSchema),
  userController.login
);

// 刷新 Token
router.post(
  '/refresh',
  validateBody(refreshTokenSchema),
  userController.refreshToken
);

/**
 * 需要认证的路由
 */

// 获取当前用户
router.get(
  '/me',
  authenticate,
  userController.getCurrentUser
);

// 更新当前用户
router.patch(
  '/me',
  authenticate,
  validateBody(updateUserSchema),
  userController.updateCurrentUser
);

// 更新当前用户密码
router.patch(
  '/me/password',
  authenticate,
  validateBody(updatePasswordSchema),
  userController.updatePassword
);

/**
 * 需要管理员权限的路由
 */

// 获取用户列表
router.get(
  '/',
  authenticate,
  authorize(UserRole.ADMIN, UserRole.SUPER_ADMIN),
  validateQuery(paginationSchema),
  userController.getUsers
);

// 获取指定用户
router.get(
  '/:id',
  authenticate,
  authorize(UserRole.ADMIN, UserRole.SUPER_ADMIN),
  validateParams(idParamSchema),
  userController.getUserById
);

// 更新指定用户
router.patch(
  '/:id',
  authenticate,
  authorize(UserRole.ADMIN, UserRole.SUPER_ADMIN),
  validateParams(idParamSchema),
  validateBody(updateUserSchema),
  userController.updateUser
);

// 删除用户
router.delete(
  '/:id',
  authenticate,
  authorize(UserRole.SUPER_ADMIN),
  validateParams(idParamSchema),
  userController.deleteUser
);

export default router;
