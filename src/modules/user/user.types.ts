/**
 * 用户相关类型定义
 */
import { z } from 'zod';
import { User, UserStatus, UserRole } from '@prisma/client';

// ===========================================
// 基础类型
// ===========================================

export { User, UserStatus, UserRole };

/**
 * 用户创建 DTO
 */
export interface CreateUserDto {
  email: string;
  username: string;
  password: string;
  name?: string;
  phone?: string;
}

/**
 * 用户更新 DTO
 */
export interface UpdateUserDto {
  name?: string;
  phone?: string;
  avatar?: string;
}

/**
 * 用户登录 DTO
 */
export interface LoginDto {
  email: string;
  password: string;
}

/**
 * 用户响应 (排除敏感字段)
 */
export interface UserResponse {
  id: string;
  email: string;
  username: string;
  name: string | null;
  avatar: string | null;
  phone: string | null;
  status: UserStatus;
  role: UserRole;
  emailVerified: boolean;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * 认证响应
 */
export interface AuthResponse {
  user: UserResponse;
  accessToken: string;
  refreshToken: string;
  expiresIn: string;
}

// ===========================================
// Zod 验证 Schema
// ===========================================

/**
 * 用户创建验证 Schema
 */
export const createUserSchema = z.object({
  email: z
    .string()
    .email('请输入有效的邮箱地址')
    .min(5, '邮箱长度不能少于5个字符')
    .max(255, '邮箱长度不能超过255个字符'),
  username: z
    .string()
    .min(3, '用户名长度不能少于3个字符')
    .max(50, '用户名长度不能超过50个字符')
    .regex(/^[a-zA-Z0-9_]+$/, '用户名只能包含字母、数字和下划线'),
  password: z
    .string()
    .min(8, '密码长度不能少于8个字符')
    .max(128, '密码长度不能超过128个字符')
    .regex(
      /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/,
      '密码必须包含大小写字母和数字'
    ),
  name: z.string().max(100, '姓名长度不能超过100个字符').optional(),
  phone: z
    .string()
    .regex(/^1[3-9]\d{9}$/, '请输入有效的手机号码')
    .optional(),
});

/**
 * 用户登录验证 Schema
 */
export const loginSchema = z.object({
  email: z.string().email('请输入有效的邮箱地址'),
  password: z.string().min(1, '请输入密码'),
});

/**
 * 用户更新验证 Schema
 */
export const updateUserSchema = z.object({
  name: z.string().max(100, '姓名长度不能超过100个字符').optional(),
  phone: z
    .string()
    .regex(/^1[3-9]\d{9}$/, '请输入有效的手机号码')
    .optional(),
  avatar: z.string().url('请输入有效的头像URL').optional(),
});

/**
 * 密码更新验证 Schema
 */
export const updatePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, '请输入当前密码'),
    newPassword: z
      .string()
      .min(8, '新密码长度不能少于8个字符')
      .max(128, '新密码长度不能超过128个字符')
      .regex(
        /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/,
        '新密码必须包含大小写字母和数字'
      ),
    confirmPassword: z.string().min(1, '请确认新密码'),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: '两次输入的密码不一致',
    path: ['confirmPassword'],
  })
  .refine((data) => data.currentPassword !== data.newPassword, {
    message: '新密码不能与当前密码相同',
    path: ['newPassword'],
  });

/**
 * 刷新 Token Schema
 */
export const refreshTokenSchema = z.object({
  refreshToken: z.string().min(1, '请提供刷新令牌'),
});

/**
 * 分页查询 Schema
 */
export const paginationSchema = z.object({
  page: z
    .string()
    .optional()
    .default('1')
    .transform((val) => parseInt(val, 10))
    .pipe(z.number().min(1, '页码必须大于0')),
  pageSize: z
    .string()
    .optional()
    .default('20')
    .transform((val) => parseInt(val, 10))
    .pipe(z.number().min(1).max(100, '每页最多100条')),
  sortBy: z.string().optional().default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).optional().default('desc'),
});

/**
 * ID 参数 Schema
 */
export const idParamSchema = z.object({
  id: z.string().cuid('无效的用户ID'),
});

// 类型导出
export type CreateUserInput = z.infer<typeof createUserSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
export type UpdatePasswordInput = z.infer<typeof updatePasswordSchema>;
export type RefreshTokenInput = z.infer<typeof refreshTokenSchema>;
export type PaginationInput = z.infer<typeof paginationSchema>;
export type IdParamInput = z.infer<typeof idParamSchema>;
