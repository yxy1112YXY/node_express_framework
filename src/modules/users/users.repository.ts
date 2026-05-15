import bcrypt from 'bcrypt';
import prisma from '../../shared/database/prisma.js';
import { User, Prisma } from '@prisma/client';
import { config } from '../../shared/config/env.js';

/**
 * 用户仓储层
 * 职责: 数据访问，不包含业务逻辑
 */
export class UserRepository {
  /**
   * 创建用户
   */
  async create(data: {
    email: string;
    username: string;
    password: string;
    name?: string;
    phone?: string;
  }): Promise<User> {
    return prisma.user.create({
      data: {
        email: data.email,
        username: data.username,
        password: data.password,
        name: data.name,
        phone: data.phone,
      },
    });
  }

  /**
   * 根据 ID 查找
   */
  async findById(id: string): Promise<User | null> {
    return prisma.user.findUnique({
      where: { id },
    });
  }

  /**
   * 根据邮箱查找
   */
  async findByEmail(email: string): Promise<User | null> {
    return prisma.user.findUnique({
      where: { email },
    });
  }

  /**
   * 根据用户名查找
   */
  async findByUsername(username: string): Promise<User | null> {
    return prisma.user.findUnique({
      where: { username },
    });
  }

  /**
   * 分页查询
   */
  async findPaginated(params: {
    page: number;
    pageSize: number;
    sortBy: string;
    sortOrder: 'asc' | 'desc';
    where?: Prisma.UserWhereInput;
  }) {
    const { page, pageSize, sortBy, sortOrder, where } = params;
    const skip = (page - 1) * pageSize;

    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where,
        skip,
        take: pageSize,
        orderBy: { [sortBy]: sortOrder },
        select: this.selectFields,
      }),
      prisma.user.count({ where }),
    ]);

    return { users, total };
  }

  /**
   * 更新用户
   */
  async update(id: string, data: Prisma.UserUpdateInput): Promise<User> {
    return prisma.user.update({
      where: { id },
      data,
    });
  }

  /**
   * 更新密码
   */
  async updatePassword(id: string, password: string): Promise<User> {
    return prisma.user.update({
      where: { id },
      data: {
        password,
        loginAttempts: 0,
        lockedUntil: null,
      },
    });
  }

  /**
   * 更新最后登录时间
   */
  async updateLastLogin(id: string): Promise<void> {
    await prisma.user.update({
      where: { id },
      data: { lastLoginAt: new Date() },
    });
  }

  /**
   * 增加登录失败次数
   */
  async incrementLoginAttempts(id: string): Promise<User> {
    return prisma.user.update({
      where: { id },
      data: {
        loginAttempts: { increment: 1 },
      },
    });
  }

  /**
   * 锁定账户
   */
  async lockAccount(id: string, lockedUntil: Date): Promise<User> {
    return prisma.user.update({
      where: { id },
      data: {
        lockedUntil,
        loginAttempts: 0,
      },
    });
  }

  /**
   * 删除用户 (软删除)
   */
  async softDelete(id: string): Promise<User> {
    return prisma.user.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
  }

  /**
   * 验证密码
   */
  async verifyPassword(user: User, password: string): Promise<boolean> {
    return bcrypt.compare(password, user.password);
  }

  /**
   * 哈希密码
   */
  async hashPassword(password: string): Promise<string> {
    return bcrypt.hash(password, config.security.bcryptRounds);
  }

  /**
   * 公开字段选择
   */
  private get selectFields() {
    return {
      id: true,
      email: true,
      username: true,
      name: true,
      avatar: true,
      phone: true,
      status: true,
      role: true,
      emailVerified: true,
      createdAt: true,
      updatedAt: true,
    };
  }
}

// 单例导出
export const userRepository = new UserRepository();
