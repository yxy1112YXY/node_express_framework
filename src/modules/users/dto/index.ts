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
 * JWT Payload 类型
 */
export interface JwtPayload {
  sub: string;
  email: string;
  role: string;
  iat?: number;
  exp?: number;
}

/**
 * Express User 类型扩展
 */
declare global {
  namespace Express {
    interface Request {
      user?: JwtPayload;
      isAuthenticated?: boolean;
    }
  }
}

// ===========================================
// DTO 定义
// ===========================================

/**
 * 用户响应 DTO (不含敏感信息)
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
 * 注册 DTO
 */
export const registerSchema = z.object({
  email: z
    .string()
    .min(1, '邮箱不能为空')
    .email('请输入有效的邮箱地址')
    .max(255, '邮箱长度不能超过 255 个字符')
    .toLowerCase()
    .trim(),
    
  username: z
    .string()
    .min(3, '用户名长度不能少于 3 个字符')
    .max(50, '用户名长度不能超过 50 个字符')
    .regex(/^[a-zA-Z0-9_]+$/, '用户名只能包含字母、数字和下划线')
    .toLowerCase()
    .trim(),
    
  password: z
    .string()
    .min(8, '密码长度不能少于 8 个字符')
    .max(128, '密码长度不能超过 128 个字符')
    .regex(
      /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/,
      '密码必须包含大小写字母和数字'
    ),
    
  name: z
    .string()
    .max(100, '姓名长度不能超过 100 个字符')
    .optional(),
    
  phone: z
    .string()
    .regex(/^1[3-9]\d{9}$/, '请输入有效的手机号码')
    .optional(),
});

/**
 * 登录 DTO
 */
export const loginSchema = z.object({
  email: z
    .string()
    .min(1, '邮箱不能为空')
    .email('请输入有效的邮箱地址')
    .toLowerCase()
    .trim(),
    
  password: z
    .string()
    .min(1, '密码不能为空'),
});

/**
 * 刷新 Token DTO
 */
export const refreshTokenSchema = z.object({
  refreshToken: z.string().min(1, '刷新令牌不能为空'),
});

/**
 * 更新用户 DTO
 */
export const updateUserSchema = z.object({
  name: z
    .string()
    .max(100, '姓名长度不能超过 100 个字符')
    .optional(),
    
  phone: z
    .string()
    .regex(/^1[3-9]\d{9}$/, '请输入有效的手机号码')
    .optional(),
    
  avatar: z
    .string()
    .url('请输入有效的头像 URL')
    .optional(),
});

/**
 * 更新密码 DTO
 */
export const updatePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, '当前密码不能为空'),
    newPassword: z
      .string()
      .min(8, '新密码长度不能少于 8 个字符')
      .max(128, '新密码长度不能超过 128 个字符')
      .regex(
        /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/,
        '新密码必须包含大小写字母和数字'
      ),
    confirmPassword: z.string().min(1, '确认密码不能为空'),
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
 * 分页查询 DTO
 */
export const paginationSchema = z.object({
  page: z
    .string()
    .optional()
    .default('1')
    .transform((val) => parseInt(val, 10))
    .pipe(z.number().min(1, '页码必须大于 0')),
    
  pageSize: z
    .string()
    .optional()
    .default('20')
    .transform((val) => parseInt(val, 10))
    .pipe(z.number().min(1).max(100, '每页最多 100 条')),
    
  sortBy: z.string().optional().default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).optional().default('desc'),
  
  // 筛选条件
  status: z.nativeEnum(UserStatus).optional(),
  role: z.nativeEnum(UserRole).optional(),
  search: z.string().optional(),
});

/**
 * ID 参数 DTO
 */
export const idParamSchema = z.object({
  id: z.string().cuid('无效的用户 ID'),
});

// ===========================================
// 类型导出
// ===========================================
export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type RefreshTokenInput = z.infer<typeof refreshTokenSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
export type UpdatePasswordInput = z.infer<typeof updatePasswordSchema>;
export type PaginationInput = z.infer<typeof paginationSchema>;
export type IdParamInput = z.infer<typeof idParamSchema>;
