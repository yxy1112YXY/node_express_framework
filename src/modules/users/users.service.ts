import { userRepository, UserRepository } from './users.repository.js';
import {
  UserResponse,
  AuthResponse,
  RegisterInput,
  LoginInput,
  UpdateUserInput,
  PaginationInput,
} from './dto/index.js';
import {
  UserNotFoundError,
  UserAlreadyExistsError,
  InvalidCredentialsError,
  AccountLockedError,
  AccountDisabledError,
  TokenExpiredError,
} from '../../shared/core/errors/app-error.js';
import {
  generateAccessToken,
  generateRefreshToken,
  verifyRefreshToken,
} from '../../shared/core/middleware/auth.middleware.js';
import { config } from '../../shared/config/env.js';
import { logger } from '../../shared/core/utils/logger.js';

const LOCK_DURATION_MS = 15 * 60 * 1000; // 15 分钟
const MAX_LOGIN_ATTEMPTS = 5;

/**
 * 用户服务层
 * 职责: 业务逻辑处理
 */
export class UserService {
  constructor(private repository: UserRepository = userRepository) {}

  /**
   * 用户注册
   */
  async register(input: RegisterInput): Promise<AuthResponse> {
    // 检查邮箱是否已存在
    const existingEmail = await this.repository.findByEmail(input.email);
    if (existingEmail) {
      throw new UserAlreadyExistsError('email');
    }

    // 检查用户名是否已存在
    const existingUsername = await this.repository.findByUsername(input.username);
    if (existingUsername) {
      throw new UserAlreadyExistsError('username');
    }

    // 哈希密码
    const passwordHash = await this.repository.hashPassword(input.password);

    // 创建用户
    const user = await this.repository.create({
      email: input.email,
      username: input.username,
      password: passwordHash,
      name: input.name,
      phone: input.phone,
    });

    logger.info({ userId: user.id, email: user.email }, 'User registered');

    // 生成 Token
    return this.createAuthResponse(user);
  }

  /**
   * 用户登录
   */
  async login(input: LoginInput): Promise<AuthResponse> {
    // 查找用户
    const user = await this.repository.findByEmail(input.email);
    if (!user) {
      throw new InvalidCredentialsError();
    }

    // 检查账户状态
    if (user.status === 'BANNED') {
      throw new AccountDisabledError();
    }

    if (user.status === 'PENDING') {
      throw new InvalidCredentialsError('账户待验证');
    }

    // 检查账户是否被锁定
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new AccountLockedError(user.lockedUntil);
    }

    // 验证密码
    const isValid = await this.repository.verifyPassword(user, input.password);
    if (!isValid) {
      const updatedUser = await this.repository.incrementLoginAttempts(user.id);

      // 检查是否需要锁定
      if (updatedUser.loginAttempts >= MAX_LOGIN_ATTEMPTS) {
        const lockedUntil = new Date(Date.now() + LOCK_DURATION_MS);
        await this.repository.lockAccount(user.id, lockedUntil);
        throw new AccountLockedError(lockedUntil);
      }

      const remaining = MAX_LOGIN_ATTEMPTS - updatedUser.loginAttempts;
      throw new InvalidCredentialsError(
        `密码错误，剩余 ${remaining} 次尝试机会`
      );
    }

    // 更新登录信息
    await this.repository.updateLastLogin(user.id);

    logger.info({ userId: user.id }, 'User logged in');

    return this.createAuthResponse(user);
  }

  /**
   * 刷新 Token
   */
  async refreshToken(refreshToken: string): Promise<AuthResponse> {
    const payload = verifyRefreshToken(refreshToken);
    
    const user = await this.repository.findById(payload.sub);
    if (!user) {
      throw new TokenExpiredError();
    }

    logger.debug({ userId: user.id }, 'Token refreshed');

    return this.createAuthResponse(user);
  }

  /**
   * 获取当前用户
   */
  async getCurrentUser(userId: string): Promise<UserResponse> {
    const user = await this.repository.findById(userId);
    if (!user) {
      throw new UserNotFoundError();
    }
    return this.toUserResponse(user);
  }

  /**
   * 根据 ID 获取用户
   */
  async getUserById(id: string): Promise<UserResponse> {
    const user = await this.repository.findById(id);
    if (!user) {
      throw new UserNotFoundError();
    }
    return this.toUserResponse(user);
  }

  /**
   * 获取用户列表 (分页)
   */
  async getUsers(
    params: Pick<PaginationInput, 'page' | 'pageSize' | 'sortBy' | 'sortOrder'> & {
      status?: string;
      role?: string;
      search?: string;
    }
  ): Promise<{ users: UserResponse[]; total: number }> {
    const { page, pageSize, sortBy, sortOrder, status, role, search } = params;

    // 构建查询条件
    const where: any = {};
    if (status) where.status = status;
    if (role) where.role = role;
    if (search) {
      where.OR = [
        { email: { contains: search, mode: 'insensitive' } },
        { username: { contains: search, mode: 'insensitive' } },
        { name: { contains: search, mode: 'insensitive' } },
      ];
    }

    const { users, total } = await this.repository.findPaginated({
      page,
      pageSize,
      sortBy,
      sortOrder,
      where,
    });

    return {
      users: users.map((u) => this.toUserResponse(u)),
      total,
    };
  }

  /**
   * 更新用户信息
   */
  async updateUser(userId: string, input: UpdateUserInput): Promise<UserResponse> {
    const user = await this.repository.update(userId, input);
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
      throw new UserNotFoundError();
    }

    // 验证当前密码
    const isValid = await this.repository.verifyPassword(user, currentPassword);
    if (!isValid) {
      throw new InvalidCredentialsError('当前密码错误');
    }

    // 哈希并更新密码
    const passwordHash = await this.repository.hashPassword(newPassword);
    await this.repository.updatePassword(userId, passwordHash);

    logger.info({ userId }, 'Password updated');
  }

  /**
   * 删除用户
   */
  async deleteUser(userId: string): Promise<void> {
    const user = await this.repository.findById(userId);
    if (!user) {
      throw new UserNotFoundError();
    }

    // 不允许删除超级管理员
    if (user.role === 'SUPER_ADMIN') {
      throw new InvalidCredentialsError('无法删除超级管理员账户');
    }

    await this.repository.softDelete(userId);

    logger.info({ userId }, 'User deleted');
  }

  // ===========================================
  // 私有方法
  // ===========================================

  /**
   * 创建认证响应
   */
  private async createAuthResponse(user: any): Promise<AuthResponse> {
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
  private toUserResponse(user: any): UserResponse {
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

// 单例导出
export const userService = new UserService();
