import bcrypt from 'bcrypt';
import prisma from '@/database/prisma';
import { User, Prisma } from '@prisma/client';
import { CreateUserDto, UpdateUserDto } from './user.types';

const SALT_ROUNDS = 12;

/**
 * 用户仓储层
 * 负责数据库直接操作
 */
export class UserRepository {
  /**
   * 创建用户
   */
  async create(data: CreateUserDto & { passwordHash: string }): Promise<User> {
    return prisma.user.create({
      data: {
        email: data.email,
        username: data.username,
        password: data.passwordHash,
        name: data.name,
        phone: data.phone,
      },
    });
  }

  /**
   * 根据 ID 查询
   */
  async findById(id: string): Promise<User | null> {
    return prisma.user.findUnique({
      where: { id },
    });
  }

  /**
   * 根据邮箱查询
   */
  async findByEmail(email: string): Promise<User | null> {
    return prisma.user.findUnique({
      where: { email },
    });
  }

  /**
   * 根据用户名查询
   */
  async findByUsername(username: string): Promise<User | null> {
    return prisma.user.findUnique({
      where: { username },
    });
  }

  /**
   * 分页查询用户列表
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
        select: {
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
        },
      }),
      prisma.user.count({ where }),
    ]);

    return { users, total };
  }

  /**
   * 更新用户
   */
  async update(id: string, data: UpdateUserDto): Promise<User> {
    return prisma.user.update({
      where: { id },
      data,
    });
  }

  /**
   * 更新密码
   */
  async updatePassword(id: string, passwordHash: string): Promise<User> {
    return prisma.user.update({
      where: { id },
      data: {
        password: passwordHash,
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
    return bcrypt.hash(password, SALT_ROUNDS);
  }
}

// 导出单例
export const userRepository = new UserRepository();
