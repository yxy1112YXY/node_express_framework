import { userRepository, UserRepository } from './user.repository';
import { userRepository } from './user.repository';
import { User } from '@prisma/client';
import {
  CreateUserDto,
  UpdateUserDto,
  UserResponse,
  AuthResponse,
} from './user.types';
import {
  ConflictError,
  NotFoundError,
  UnauthorizedError,
  AccountLockedError,
  ClientError,
} from '@/common/utils/app-error';
import { generateAccessToken, generateRefreshToken, verifyRefreshToken } from '@/common/middlewares/auth.middleware';
import { config } from '@/config/env';

const LOCK_DURATION_MS = 15 * 60 * 1000; // 15 分钟
const MAX_LOGIN_ATTEMPTS = 5;

/**
 * 用户服务层
 * 负责业务逻辑处理
 */
export class UserService {
  constructor(private repository: UserRepository = userRepository) {}

  /**
   * 注册新用户
   */
  async register(data: CreateUserDto): Promise<AuthResponse> {
    // 检查邮箱是否已存在
    const existingEmail = await this.repository.findByEmail(data.email);
    if (existingEmail) {
      throw new ConflictError('该邮箱已被注册', 'USER_ALREADY_EXISTS');
    }

    // 检查用户名是否已存在
    const existingUsername = await this.repository.findByUsername(data.username);
    if (existingUsername) {
      throw new ConflictError('该用户名已被使用', 'USER_ALREADY_EXISTS');
    }

    // 哈希密码
    const passwordHash = await this.repository.hashPassword(data.password);

    // 创建用户
    const user = await this.repository.create({
      ...data,
      passwordHash,
    });

    // 生成 Token
    return this.generateAuthResponse(user);
  }

  /**
   * 用户登录
   */
  async login(email: string, password: string): Promise<AuthResponse> {
    // 查找用户
    const user = await this.repository.findByEmail(email);
    if (!user) {
      throw new UnauthorizedError('邮箱或密码错误', 'INVALID_CREDENTIALS');
    }

    // 检查账户状态
    if (user.status === 'BANNED') {
      throw new UnauthorizedError('账户已被禁用', 'ACCOUNT_DISABLED');
    }

    if (user.status === 'PENDING') {
      throw new UnauthorizedError('账户待验证', 'EMAIL_NOT_VERIFIED');
    }

    // 检查账户是否被锁定
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new AccountLockedError(user.lockedUntil);
    }

    // 验证密码
    const isValid = await this.repository.verifyPassword(user, password);
    if (!isValid) {
      // 增加登录失败次数
      const updatedUser = await this.repository.incrementLoginAttempts(user.id);

      // 检查是否需要锁定账户
      if (updatedUser.loginAttempts >= MAX_LOGIN_ATTEMPTS) {
        const lockedUntil = new Date(Date.now() + LOCK_DURATION_MS);
        await this.repository.lockAccount(user.id, lockedUntil);
        throw new AccountLockedError(lockedUntil);
      }

      throw new UnauthorizedError(
        `邮箱或密码错误，剩余${MAX_LOGIN_ATTEMPTS - updatedUser.loginAttempts}次尝试机会`,
        'INVALID_CREDENTIALS'
      );
    }

    // 更新最后登录时间
    await this.repository.updateLastLogin(user.id);

    // 生成 Token
    return this.generateAuthResponse(user);
  }

  /**
   * 刷新 Token
   */
  async refreshToken(refreshToken: string): Promise<AuthResponse> {
    try {
      const payload = verifyRefreshToken(refreshToken);
      const user = await this.repository.findById(payload.sub);

      if (!user) {
        throw new UnauthorizedError('用户不存在');
      }

      return this.generateAuthResponse(user);
    } catch {
      throw new UnauthorizedError('刷新令牌无效或已过期', 'TOKEN_INVALID');
    }
  }

  /**
   * 获取当前用户信息
   */
  async getCurrentUser(userId: string): Promise<UserResponse> {
    const user = await this.repository.findById(userId);
    if (!user) {
      throw new NotFoundError('用户');
    }
    return this.toUserResponse(user);
  }

  /**
   * 根据 ID 获取用户
   */
  async getUserById(id: string): Promise<UserResponse> {
    const user = await this.repository.findById(id);
    if (!user) {
      throw new NotFoundError('用户', 'USER_NOT_FOUND');
    }
    return this.toUserResponse(user);
  }

  /**
   * 获取用户列表 (分页)
   */
  async getUsers(params: {
    page: number;
    pageSize: number;
    sortBy: string;
    sortOrder: 'asc' | 'desc';
  }): Promise<{ users: UserResponse[]; total: number }> {
    const { page, pageSize, sortBy, sortOrder } = params;

    const { users, total } = await this.repository.findPaginated({
      page,
      pageSize,
      sortBy,
      sortOrder,
    });

    return {
      users: users.map((user) => this.toUserResponse(user)),
      total,
    };
  }

  /**
   * 更新用户信息
   */
  async updateUser(userId: string, data: UpdateUserDto): Promise<UserResponse> {
    const user = await this.repository.update(userId, data);
    return this.toUserResponse(user);
  }

  /**
   * 更新密码
   */
  async updatePassword(
    userId: string,
    currentPassword: string,
    newPassword: string
  ): Promise<void> {
    const user = await this.repository.findById(userId);
    if (!user) {
      throw new NotFoundError('用户');
    }

    // 验证当前密码
    const isValid = await this.repository.verifyPassword(user, currentPassword);
    if (!isValid) {
      throw new UnauthorizedError('当前密码错误', 'INVALID_CREDENTIALS');
    }

    // 哈希新密码并更新
    const passwordHash = await this.repository.hashPassword(newPassword);
    await this.repository.updatePassword(userId, passwordHash);
  }

  /**
   * 删除用户
   */
  async deleteUser(userId: string): Promise<void> {
    const user = await this.repository.findById(userId);
    if (!user) {
      throw new NotFoundError('用户');
    }
    await this.repository.softDelete(userId);
  }

  /**
   * 生成认证响应
   */
  private generateAuthResponse(user: User): AuthResponse {
    const accessToken = generateAccessToken({
      id: user.id,
      email: user.email,
      role: user.role,
    });

    const refreshToken = generateRefreshToken(user.id);

    return {
      user: this.toUserResponse(user),
      accessToken,
      refreshToken,
      expiresIn: config.jwt.expiresIn,
    };
  }

  /**
   * 转换为用户响应 DTO
   */
  private toUserResponse(user: User): UserResponse {
    return {
      id: user.id,
      email: user.email,
      username: user.username,
      name: user.name,
      avatar: user.avatar,
      phone: user.phone,
      status: user.status,
      role: user.role,
      emailVerified: user.emailVerified,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  }
}

// 导出单例
export const userService = new UserService();
