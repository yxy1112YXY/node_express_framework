/**
 * 数据验证增强模块
 * 基于 Zod 的高级验证功能
 */

import { z, ZodSchema, ZodError, ZodIssue } from 'zod';
import { Request, ValidationChain } from 'express';
import { badRequest } from '../errors/error-handler.js';

// ===========================================
// 类型定义
// ===========================================

export interface ValidationResult<T = unknown> {
  success: boolean;
  data?: T;
  errors?: ValidationError[];
}

export interface ValidationError {
  field: string;
  message: string;
  code: string;
  value?: unknown;
}

export interface ValidationOptions {
  stripUnknown?: boolean;
  abortEarly?: boolean;
  transform?: boolean;
}

// ===========================================
// 常用验证模式
// ===========================================

export const patterns = {
  // 用户名: 4-20个字符，字母数字下划线
  username: /^[a-zA-Z0-9_]{4,20}$/,
  
  // 密码: 至少8位，包含大小写字母和数字
  password: /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)[a-zA-Z\d@$!%*?&]{8,}$/,
  
  // 中国手机号
  phoneCN: /^1[3-9]\d{9}$/,
  
  // 邮箱
  email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
  
  // URL
  url: /^https?:\/\/(www\.)?[-a-zA-Z0-9@:%._\+~#=]{1,256}\.[a-zA-Z0-9()]{1,6}\b([-a-zA-Z0-9()@:%_\+.~#?&//=]*)$/,
  
  // IPv4
  ipv4: /^((25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$/,
  
  // UUID
  uuid: /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
  
  // 日期 ISO 格式
  isoDate: /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}(\.\d{3})?(Z|[+-]\d{2}:\d{2})?)?$/,
};

// ===========================================
# 预定义验证 Schema
// ===========================================

/**
 * 分页参数
 */
export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  sort: z.string().optional(),
  order: z.enum(['asc', 'desc']).optional(),
});

/**
 * ID 参数
 */
export const idParamSchema = z.object({
  id: z.string().uuid('Invalid ID format'),
});

/**
 * 用户注册
 */
export const registerSchema = z.object({
  email: z.string().email('Invalid email format'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .regex(/[a-z]/, 'Password must contain lowercase letter')
    .regex(/[A-Z]/, 'Password must contain uppercase letter')
    .regex(/\d/, 'Password must contain number'),
  username: z
    .string()
    .min(4, 'Username must be at least 4 characters')
    .max(20, 'Username must be at most 20 characters')
    .regex(/^[a-zA-Z0-9_]+$/, 'Username can only contain letters, numbers, and underscores'),
  firstName: z.string().min(1).max(50).optional(),
  lastName: z.string().min(1).max(50).optional(),
});

/**
 * 用户登录
 */
export const loginSchema = z.object({
  email: z.string().email('Invalid email format'),
  password: z.string().min(1, 'Password is required'),
  rememberMe: z.boolean().optional().default(false),
});

/**
 * 密码修改
 */
export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: z
    .string()
    .min(8, 'New password must be at least 8 characters')
    .regex(/[a-z]/, 'Password must contain lowercase letter')
    .regex(/[A-Z]/, 'Password must contain uppercase letter')
    .regex(/\d/, 'Password must contain number')
    .regex(/[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/, 'Password must contain special character'),
});

/**
 * 邮箱验证
 */
export const emailVerificationSchema = z.object({
  token: z.string().min(1, 'Verification token is required'),
});

/**
 * 密码重置请求
 */
export const forgotPasswordSchema = z.object({
  email: z.string().email('Invalid email format'),
});

/**
 * 密码重置
 */
export const resetPasswordSchema = z.object({
  token: z.string().min(1, 'Reset token is required'),
  newPassword: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .regex(/[a-z]/, 'Password must contain lowercase letter')
    .regex(/[A-Z]/, 'Password must contain uppercase letter')
    .regex(/\d/, 'Password must contain number'),
});

/**
 * 更新用户资料
 */
export const updateProfileSchema = z.object({
  firstName: z.string().min(1).max(50).optional(),
  lastName: z.string().min(1).max(50).optional(),
  phone: z.string().regex(patterns.phoneCN, 'Invalid phone number').optional(),
  bio: z.string().max(500).optional(),
  avatar: z.string().url().optional(),
});

/**
 * 文件上传
 */
export const fileUploadSchema = z.object({
  fieldname: z.string().min(1),
  originalname: z.string().min(1),
  mimetype: z.string().min(1),
  size: z.number().positive().max(10 * 1024 * 1024, 'File too large'),
});

/**
 * 批量操作
 */
export const batchOperationSchema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(100),
  action: z.enum(['delete', 'update', 'archive']),
  data: z.record(z.unknown()).optional(),
});

// ===========================================
# 验证工具函数
// ===========================================

/**
 * 验证数据
 */
export function validate<T>(schema: ZodSchema<T>, data: unknown, options?: ValidationOptions): ValidationResult<T> {
  try {
    const result = schema.parse(data, {
      strict: !options?.stripUnknown,
      abortEarly: options?.abortEarly ?? false,
    });

    if (options?.transform) {
      // 数据已经在 parse 中转换
    }

    return { success: true, data: result };
  } catch (error) {
    if (error instanceof ZodError) {
      return {
        success: false,
        errors: formatZodErrors(error),
      };
    }
    throw error;
  }
}

/**
 * 安全验证 (不抛出异常)
 */
export function safeValidate<T>(
  schema: ZodSchema<T>,
  data: unknown,
  options?: ValidationOptions
): ValidationResult<T> {
  try {
    return validate(schema, data, options);
  } catch {
    return {
      success: false,
      errors: [{ field: '_general', message: 'Validation failed', code: 'VALIDATION_ERROR' }],
    };
  }
}

/**
 * 异步验证
 */
export async function validateAsync<T>(
  schema: ZodSchema<T>,
  data: unknown,
  options?: ValidationOptions
): Promise<ValidationResult<T>> {
  try {
    const result = await schema.parseAsync(data, {
      strict: !options?.stripUnknown,
      abortEarly: options?.abortEarly ?? false,
    });

    return { success: true, data: result };
  } catch (error) {
    if (error instanceof ZodError) {
      return {
        success: false,
        errors: formatZodErrors(error),
      };
    }
    throw error;
  }
}

/**
 * 格式化 Zod 错误
 */
function formatZodErrors(error: ZodError): ValidationError[] {
  return error.issues.map((issue: ZodIssue) => ({
    field: issue.path.join('.'),
    message: issue.message,
    code: issue.code,
    value: issue.code === 'invalid_type' ? issue.received : undefined,
  }));
}

/**
 * 部分验证
 */
export function partial<T extends ZodSchema>(schema: T): ZodSchema<Partial<z.infer<T>>> {
  return z.object({
    ...schema.parse({}).constructor.prototype,
  }).partial();
}

/**
 * 必需子集验证
 */
export function required<T extends ZodSchema>(schema: T): ZodSchema<Partial<z.infer<T>>> {
  return schema.partial().required();
}

// ===========================================
# Express 验证中间件工厂
// ===========================================

/**
 * 创建验证中间件
 */
export function validateBody<T>(schema: ZodSchema<T>, options?: ValidationOptions) {
  return (req: Request, res: Response, next: Function) => {
    const result = validate(schema, req.body, { ...options, stripUnknown: true });

    if (!result.success) {
      return badRequest(res, {
        message: 'Validation failed',
        code: 'VALIDATION_ERROR',
        details: result.errors,
      });
    }

    req.body = result.data;
    next();
  };
}

/**
 * 创建查询验证中间件
 */
export function validateQuery<T>(schema: ZodSchema<T>, options?: ValidationOptions) {
  return (req: Request, res: Response, next: Function) => {
    const result = validate(schema, req.query, options);

    if (!result.success) {
      return badRequest(res, {
        message: 'Invalid query parameters',
        code: 'VALIDATION_ERROR',
        details: result.errors,
      });
    }

    req.query = result.data as any;
    next();
  };
}

/**
 * 创建路径参数验证中间件
 */
export function validateParams<T>(schema: ZodSchema<T>, options?: ValidationOptions) {
  return (req: Request, res: Response, next: Function) => {
    const result = validate(schema, req.params, options);

    if (!result.success) {
      return badRequest(res, {
        message: 'Invalid path parameters',
        code: 'VALIDATION_ERROR',
        details: result.errors,
      });
    }

    req.params = result.data as any;
    next();
  };
}

/**
 * 组合验证中间件
 */
export function validateRequest(body?: ZodSchema, query?: ZodSchema, params?: ZodSchema) {
  return [
    body ? validateBody(body) : (req: Request, _res: Response, next: Function) => next(),
    query ? validateQuery(query) : (req: Request, _res: Response, next: Function) => next(),
    params ? validateParams(params) : (req: Request, _res: Response, next: Function) => next(),
  ];
}

// ===========================================
# 动态 Schema 生成器
// ===========================================

/**
 * 创建过滤 Schema
 */
export function createFilterSchema<T extends Record<string, ZodSchemaAny>>(
  fields: T
): ZodSchema<{ [K in keyof T]?: z.infer<T[K]> }> {
  const schema: Record<string, any> = {};

  for (const [key, fieldSchema] of Object.entries(fields)) {
    schema[key] = fieldSchema.optional();
  }

  return z.object(schema);
}

/**
 * 创建排序 Schema
 */
export function createSortSchema(allowedFields: string[]): ZodSchema<{
  sort?: string;
  order?: 'asc' | 'desc';
}> {
  return z.object({
    sort: z.string().refine((val) => allowedFields.includes(val), {
      message: `Sort field must be one of: ${allowedFields.join(', ')}`,
    }).optional(),
    order: z.enum(['asc', 'desc']).optional(),
  });
}

/**
 * 创建搜索 Schema
 */
export function createSearchSchema(): ZodSchema<{
  q?: string;
  fields?: string[];
}> {
  return z.object({
    q: z.string().min(1).max(200).optional(),
    fields: z.array(z.string()).optional(),
  });
}

/**
 * 创建日期范围 Schema
 */
export function createDateRangeSchema(): ZodSchema<{
  startDate?: string;
  endDate?: string;
  dateField?: 'createdAt' | 'updatedAt';
}> {
  return z.object({
    startDate: z.string().regex(patterns.isoDate).optional(),
    endDate: z.string().regex(patterns.isoDate).optional(),
    dateField: z.enum(['createdAt', 'updatedAt']).optional(),
  }).refine(
    (data) => {
      if (data.startDate && data.endDate) {
        return new Date(data.startDate) <= new Date(data.endDate);
      }
      return true;
    },
    { message: 'startDate must be before endDate' }
  );
}

// ===========================================
# 导出
// ===========================================

export { z };

export default {
  patterns,
  schemas: {
    pagination: paginationSchema,
    idParam: idParamSchema,
    register: registerSchema,
    login: loginSchema,
    changePassword: changePasswordSchema,
    emailVerification: emailVerificationSchema,
    forgotPassword: forgotPasswordSchema,
    resetPassword: resetPasswordSchema,
    updateProfile: updateProfileSchema,
    fileUpload: fileUploadSchema,
    batchOperation: batchOperationSchema,
  },
  validate,
  safeValidate,
  validateAsync,
  validateBody,
  validateQuery,
  validateParams,
  validateRequest,
  createFilterSchema,
  createSortSchema,
  createSearchSchema,
  createDateRangeSchema,
};
