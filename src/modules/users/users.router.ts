import { Router } from 'express';
import { userController } from './users.controller.js';
import { authenticate, authorize } from '../../shared/core/middleware/auth.middleware.js';
import { loginLimiter, registerLimiter } from '../../shared/core/middleware/rate-limiter.js';
import { UserRole } from './dto/index.js';

const router = Router();

/**
 * ===========================================
 * 公开路由 (无需认证)
 * ===========================================
 */

/**
 * POST /users/register - 用户注册
 */
router.post('/register', registerLimiter, ...userController.register);

/**
 * POST /users/login - 用户登录
 */
router.post('/login', loginLimiter, ...userController.login);

/**
 * POST /users/refresh - 刷新 Token
 */
router.post('/refresh', ...userController.refreshToken);

/**
 * ===========================================
 * 需要认证的路由
 * ===========================================
 */

/**
 * GET /users/me - 获取当前用户
 */
router.get('/me', authenticate, userController.getCurrentUser);

/**
 * PATCH /users/me - 更新当前用户
 */
router.patch('/me', authenticate, ...userController.updateCurrentUser);

/**
 * PATCH /users/me/password - 更新当前用户密码
 */
router.patch('/me/password', authenticate, ...userController.updatePassword);

/**
 * ===========================================
 * 需要管理员权限的路由
 * ===========================================
 */

/**
 * GET /users - 获取用户列表
 */
router.get(
  '/',
  authenticate,
  authorize(UserRole.ADMIN, UserRole.SUPER_ADMIN),
  ...userController.getUsers
);

/**
 * GET /users/:id - 获取指定用户
 */
router.get(
  '/:id',
  authenticate,
  authorize(UserRole.ADMIN, UserRole.SUPER_ADMIN),
  ...userController.getUserById
);

/**
 * PATCH /users/:id - 更新指定用户
 */
router.patch(
  '/:id',
  authenticate,
  authorize(UserRole.ADMIN, UserRole.SUPER_ADMIN),
  ...userController.updateUser
);

/**
 * DELETE /users/:id - 删除用户 (仅超级管理员)
 */
router.delete(
  '/:id',
  authenticate,
  authorize(UserRole.SUPER_ADMIN),
  ...userController.deleteUser
);

export default router;
