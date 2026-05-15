/**
 * 自定义应用错误类
 * 所有业务错误都应该继承此类
 */
export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly isOperational: boolean;
  public readonly details?: Record<string, unknown>;

  constructor(
    message: string,
    statusCode: number = 500,
    code: string = 'INTERNAL_ERROR',
    details?: Record<string, unknown>
  ) {
    super(message);
    
    this.statusCode = statusCode;
    this.code = code;
    this.isOperational = true;
    this.details = details;
    
    // 捕获堆栈跟踪
    Error.captureStackTrace(this, this.constructor);
    
    // 保持原型链
    Object.setPrototypeOf(this, AppError.prototype);
  }
}

/**
 * 客户端错误 (4xx)
 */
export class ClientError extends AppError {
  constructor(message: string, code: string = 'BAD_REQUEST', details?: Record<string, unknown>) {
    super(message, 400, code, details);
  }
}

/**
 * 未认证错误
 */
export class UnauthorizedError extends AppError {
  constructor(message: string = '未认证', code: string = 'UNAUTHORIZED') {
    super(message, 401, code);
  }
}

/**
 * 禁止访问错误
 */
export class ForbiddenError extends AppError {
  constructor(message: string = '无权限访问', code: string = 'FORBIDDEN') {
    super(message, 403, code);
  }
}

/**
 * 资源未找到错误
 */
export class NotFoundError extends AppError {
  constructor(resource: string = '资源', code: string = 'NOT_FOUND') {
    super(`${resource}不存在`, 404, code);
  }
}

/**
 * 验证错误
 */
export class ValidationError extends AppError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, 422, 'VALIDATION_ERROR', details);
  }
}

/**
 * 冲突错误 (如重复资源)
 */
export class ConflictError extends AppError {
  constructor(message: string, code: string = 'CONFLICT') {
    super(message, 409, code);
  }
}

/**
 * 速率限制错误
 */
export class RateLimitError extends AppError {
  constructor(message: string = '请求过于频繁', retryAfter?: number) {
    super(message, 429, 'RATE_LIMIT_EXCEEDED', { retryAfter });
  }
}

/**
 * 账户锁定错误
 */
export class AccountLockedError extends AppError {
  constructor(lockedUntil: Date) {
    super('账户已被锁定，请稍后再试', 423, 'ACCOUNT_LOCKED', { 
      lockedUntil: lockedUntil.toISOString() 
    });
  }
}

/**
 * 判断是否为 AppError 实例
 */
export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}

/**
 * 格式化错误响应
 */
export function formatError(error: AppError) {
  return {
    success: false,
    error: {
      code: error.code,
      message: error.message,
      ...(error.details && { details: error.details }),
    },
  };
}
