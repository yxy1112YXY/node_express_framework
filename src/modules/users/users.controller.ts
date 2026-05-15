import { Request, Response } from 'express';
import { asyncHandler } from '../../shared/core/errors/error-handler.js';
import { userService } from './users.service.js';
import {
  registerSchema,
  loginSchema,
  refreshTokenSchema,
  updateUserSchema,
  updatePasswordSchema,
  paginationSchema,
  idParamSchema,
  RegisterInput,
  LoginInput,
  RefreshTokenInput,
  UpdateUserInput,
  UpdatePasswordInput,
  PaginationInput,
} from './dto/index.js';
import { validateBody, validateQuery, validateParams } from '../../shared/core/middleware/validate.middleware.js';

/**
 * 用户控制器
 * 职责: HTTP 请求/响应处理
 */
export class UserController {
  /**
   * POST /users/register - 注册
   */
  register = [
    validateBody(registerSchema),
    asyncHandler(async (req: Request, res: Response) => {
      const input = req.validatedBody as RegisterInput;
      const result = await userService.register(input);
      res.created(result, '注册成功');
    }),
  ];

  /**
   * POST /users/login - 登录
   */
  login = [
    validateBody(loginSchema),
    asyncHandler(async (req: Request, res: Response) => {
      const input = req.validatedBody as LoginInput;
      const result = await userService.login(input);
      res.ok(result, '登录成功');
    }),
  ];

  /**
   * POST /users/refresh - 刷新 Token
   */
  refreshToken = [
    validateBody(refreshTokenSchema),
    asyncHandler(async (req: Request, res: Response) => {
      const input = req.validatedBody as RefreshTokenInput;
      const result = await userService.refreshToken(input.refreshToken);
      res.ok(result, '刷新成功');
    }),
  ];

  /**
   * GET /users/me - 获取当前用户
   */
  getCurrentUser = asyncHandler(async (req: Request, res: Response) => {
    const userId = req.user!.sub;
    const user = await userService.getCurrentUser(userId);
    res.ok(user);
  });

  /**
   * PATCH /users/me - 更新当前用户
   */
  updateCurrentUser = [
    validateBody(updateUserSchema),
    asyncHandler(async (req: Request, res: Response) => {
      const userId = req.user!.sub;
      const input = req.validatedBody as UpdateUserInput;
      const user = await userService.updateUser(userId, input);
      res.ok(user, '更新成功');
    }),
  ];

  /**
   * PATCH /users/me/password - 更新密码
   */
  updatePassword = [
    validateBody(updatePasswordSchema),
    asyncHandler(async (req: Request, res: Response) => {
      const userId = req.user!.sub;
      const { currentPassword, newPassword } = req.validatedBody as UpdatePasswordInput;
      await userService.updatePassword(userId, currentPassword, newPassword);
      res.ok(null, '密码更新成功');
    }),
  ];

  /**
   * GET /users - 获取用户列表 (管理员)
   */
  getUsers = [
    validateQuery(paginationSchema),
    asyncHandler(async (req: Request, res: Response) => {
      const params = req.validatedQuery as unknown as PaginationInput;
      const result = await userService.getUsers(params);
      res.paginated(result.users, {
        page: params.page,
        pageSize: params.pageSize,
        total: result.total,
      });
    }),
  ];

  /**
   * GET /users/:id - 获取指定用户 (管理员)
   */
  getUserById = [
    validateParams(idParamSchema),
    asyncHandler(async (req: Request, res: Response) => {
      const { id } = req.params;
      const user = await userService.getUserById(id);
      res.ok(user);
    }),
  ];

  /**
   * PATCH /users/:id - 更新指定用户 (管理员)
   */
  updateUser = [
    validateParams(idParamSchema),
    validateBody(updateUserSchema),
    asyncHandler(async (req: Request, res: Response) => {
      const { id } = req.params;
      const input = req.validatedBody as UpdateUserInput;
      const user = await userService.updateUser(id, input);
      res.ok(user, '更新成功');
    }),
  ];

  /**
   * DELETE /users/:id - 删除用户 (超级管理员)
   */
  deleteUser = [
    validateParams(idParamSchema),
    asyncHandler(async (req: Request, res: Response) => {
      const { id } = req.params;
      await userService.deleteUser(id);
      res.noContent();
    }),
  ];
}

export const userController = new UserController();
