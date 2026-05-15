import { ErrorCode, ErrorStatusMap } from './error-code.js';

/**
 * 基础应用错误类
 * 所有业务错误都应该继承此类
 */
export class AppError extends Error {
  public readonly code: ErrorCode;
  public readonly statusCode: number;
  public readonly isOperational: boolean;
  public readonly details?: Record<string, unknown>;
  public readonly timestamp: string;

  constructor(
    message: string,
    code: ErrorCode,
    details?: Record<string, unknown>,
    options?: { cause?: unknown }
  ) {
    super(message, options);
    
    this.name = this.constructor.name;
    this.code = code;
    this.statusCode = ErrorStatusMap[code] ?? 500;
    this.isOperational = true;
    this.details = details;
    this.timestamp = new Date().toISOString();

    // 捕获堆栈跟踪
    Error.captureStackTrace(this, this.constructor);
    Object.setPrototypeOf(this, AppError.prototype);
  }

  /**
   * 转换为 JSON 格式
   */
  toJSON(): Record<string, unknown> {
    return {
      name: this.name,
      code: this.code,
      message: this.message,
      ...(this.details && Object.keys(this.details).length > 0 && { details: this.details }),
      timestamp: this.timestamp,
    };
  }
}

// ===========================================
// HTTP 错误
// ===========================================

export class BadRequestError extends AppError {
  constructor(message: string = '请求参数错误', details?: Record<string, unknown>) {
    super(message, 'BAD_REQUEST', details);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message: string = '未认证', code: ErrorCode = 'UNAUTHORIZED', details?: Record<string, unknown>) {
    super(message, code, details);
  }
}

export class ForbiddenError extends AppError {
  constructor(message: string = '无权限访问', details?: Record<string, unknown>) {
    super(message, 'FORBIDDEN', details);
  }
}

export class NotFoundError extends AppError {
  constructor(resource: string = '资源') {
    super(`${resource}不存在或已被删除`, 'NOT_FOUND');
  }
}

export class ConflictError extends AppError {
  constructor(message: string, code: ErrorCode = 'CONFLICT') {
    super(message, code);
  }
}

export class UnprocessableEntityError extends AppError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, 'UNPROCESSABLE_ENTITY', details);
  }
}

export class TooManyRequestsError extends AppError {
  constructor(message: string = '请求过于频繁', retryAfter?: number) {
    super(message, 'TOO_MANY_REQUESTS', retryAfter ? { retryAfter } : undefined);
  }
}

export class InternalServerError extends AppError {
  constructor(message: string = '服务器内部错误', details?: Record<string, unknown>) {
    super(message, 'INTERNAL_SERVER_ERROR', details);
  }
}

export class ServiceUnavailableError extends AppError {
  constructor(message: string = '服务暂时不可用') {
    super(message, 'SERVICE_UNAVAILABLE');
  }
}

// ===========================================
// 认证错误
// ===========================================

export class TokenError extends UnauthorizedError {
  constructor(message: string, code: ErrorCode = 'TOKEN_INVALID') {
    super(message, code);
  }
}

export class TokenExpiredError extends TokenError {
  constructor() {
    super('令牌已过期，请重新登录', 'TOKEN_EXPIRED');
  }
}

export class InvalidCredentialsError extends UnauthorizedError {
  constructor(message: string = '用户名或密码错误') {
    super(message, 'INVALID_CREDENTIALS');
  }
}

export class AccountLockedError extends AppError {
  constructor(lockedUntil: Date) {
    super('账户已被锁定，请稍后再试', 'ACCOUNT_LOCKED', {
      lockedUntil: lockedUntil.toISOString(),
    });
  }
}

export class AccountDisabledError extends ForbiddenError {
  constructor() {
    super('账户已被禁用');
  }
}

export class EmailNotVerifiedError extends ForbiddenError {
  constructor() {
    super('请先验证邮箱', 'EMAIL_NOT_VERIFIED');
  }
}

// ===========================================
// 验证错误
// ===========================================

export class ValidationError extends UnprocessableEntityError {
  constructor(message: string = '数据验证失败', details?: Record<string, unknown>) {
    super(message, details);
  }
}

export class PasswordTooWeakError extends ValidationError {
  constructor(reasons: string[]) {
    super('密码强度不足', { reasons });
  }
}

// ===========================================
// 资源错误
// ===========================================

export class UserNotFoundError extends NotFoundError {
  constructor() {
    super('用户');
  }
}

export class UserAlreadyExistsError extends ConflictError {
  constructor(field: 'email' | 'username') {
    super(`该${field}已被注册`, 'USER_ALREADY_EXISTS');
  }
}

export class PostNotFoundError extends NotFoundError {
  constructor() {
    super('文章');
  }
}

export class ProductNotFoundError extends NotFoundError {
  constructor() {
    super('商品');
  }
}

export class ProductOutOfStockError extends BadRequestError {
  constructor(productName?: string) {
    super(productName ? `${productName}库存不足` : '商品库存不足', {
      code: 'PRODUCT_OUT_OF_STOCK',
    });
  }
}

// ===========================================
// 工具函数
// ===========================================

/**
 * 判断是否为 AppError 实例
 */
export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}

/**
 * 判断是否为客户端错误 (4xx)
 */
export function isClientError(error: AppError): boolean {
  return error.statusCode >= 400 && error.statusCode < 500;
}

/**
 * 判断是否为服务器错误 (5xx)
 */
export function isServerError(error: AppError): boolean {
  return error.statusCode >= 500;
}

/**
 * 安全克隆错误 (避免循环引用)
 */
export function cloneError(error: AppError): AppError {
  return new AppError(
    error.message,
    error.code,
    error.details
  );
}
