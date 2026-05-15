import { Request, Response } from 'express';
import { asyncHandler } from '@/common/utils/async-handler';
import { response } from '@/common/utils/response-helper';
import { userService } from './user.service';
import {
  createUserSchema,
  loginSchema,
  updateUserSchema,
  updatePasswordSchema,
  refreshTokenSchema,
  paginationSchema,
  CreateUserInput,
  LoginInput,
  UpdateUserInput,
  UpdatePasswordInput,
  RefreshTokenInput,
} from './user.types';

/**
 * 用户控制器
 * 处理 HTTP 请求/响应
 */
export class UserController {
  /**
   * POST /users/register - 注册新用户
   */
  register = asyncHandler(async (req: Request, res: Response) => {
    const data = req.validatedBody as CreateUserInput;
    const result = await userService.register(data);
    res.created(result, '注册成功');
  });

  /**
   * POST /users/login - 用户登录
   */
  login = asyncHandler(async (req: Request, res: Response) => {
    const data = req.validatedBody as LoginInput;
    const result = await userService.login(data.email, data.password);
    res.success(result, '登录成功');
  });

  /**
   * POST /users/refresh - 刷新 Token
   */
  refreshToken = asyncHandler(async (req: Request, res: Response) => {
    const data = req.validatedBody as RefreshTokenInput;
    const result = await userService.refreshToken(data.refreshToken);
    res.success(result, '刷新成功');
  });

  /**
   * GET /users/me - 获取当前用户信息
   */
  getCurrentUser = asyncHandler(async (req: Request, res: Response) => {
    const userId = req.user!.id;
    const user = await userService.getCurrentUser(userId);
    response(res).success(user);
  });

  /**
   * GET /users - 获取用户列表
   */
  getUsers = asyncHandler(async (req: Request, res: Response) => {
    const { page, pageSize, sortBy, sortOrder } = req.validatedQuery as {
      page: number;
      pageSize: number;
      sortBy: string;
      sortOrder: 'asc' | 'desc';
    };

    const result = await userService.getUsers({ page, pageSize, sortBy, sortOrder });
    
    response(res).paginated(result.users, { page, pageSize, total: result.total });
  });

  /**
   * GET /users/:id - 获取单个用户
   */
  getUserById = asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const user = await userService.getUserById(id);
    response(res).success(user);
  });

  /**
   * PATCH /users/me - 更新当前用户信息
   */
  updateCurrentUser = asyncHandler(async (req: Request, res: Response) => {
    const userId = req.user!.id;
    const data = req.validatedBody as UpdateUserInput;
    const user = await userService.updateUser(userId, data);
    response(res).success(user, '更新成功');
  });

  /**
   * PATCH /users/:id - 更新指定用户
   */
  updateUser = asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const data = req.validatedBody as UpdateUserInput;
    const user = await userService.updateUser(id, data);
    response(res).success(user, '更新成功');
  });

  /**
   * PATCH /users/me/password - 更新密码
   */
  updatePassword = asyncHandler(async (req: Request, res: Response) => {
    const userId = req.user!.id;
    const data = req.validatedBody as UpdatePasswordInput;
    await userService.updatePassword(userId, data.currentPassword, data.newPassword);
    response(res).success(null, '密码更新成功');
  });

  /**
   * DELETE /users/:id - 删除用户
   */
  deleteUser = asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    await userService.deleteUser(id);
    response(res).noContent();
  });
}

// 导出单例
export const userController = new UserController();
