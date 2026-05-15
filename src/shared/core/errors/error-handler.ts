import { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { v4 as uuidv4 } from 'uuid';
import { AppError, isAppError, isServerError } from './app-error.js';
import { ErrorStatusMap } from './error-code.js';
import { logger } from '../utils/logger.js';

// 扩展 Express Request 添加 requestId
declare global {
  namespace Express {
    interface Request {
      requestId: string;
      startTime?: number;
    }
  }
}

/**
 * 生成请求 ID 中间件
 */
export function requestIdMiddleware(req: Request, _res: Response, next: NextFunction): void {
  req.requestId = (req.headers['x-request-id'] as string) || uuidv4();
  req.startTime = Date.now();
  next();
}

/**
 * 全局错误处理中间件
 * 
 * 职责:
 * 1. 区分可预期错误 (AppError) 和未知错误
 * 2. 记录错误日志 (包含完整上下文)
 * 3. 生产环境隐藏内部错误详情
 * 4. 返回统一的错误响应格式
 */
export function errorHandler(
  err: Error | AppError,
  req: Request,
  res: Response,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _next: NextFunction
): void {
  // 记录错误日志
  const errorLog = buildErrorLog(err, req);
  
  if (isAppError(err)) {
    if (isServerError(err)) {
      logger.error({ ...errorLog }, 'Server error occurred');
    } else {
      logger.warn({ ...errorLog }, 'Client error occurred');
    }
    
    sendErrorResponse(res, err, req.requestId);
    return;
  }

  // Prisma 错误处理
  if (isPrismaError(err)) {
    handlePrismaError(err, res, req.requestId, req);
    return;
  }

  // Zod 验证错误处理
  if (err instanceof ZodError) {
    const validationError = new AppError(
      '数据验证失败',
      'VALIDATION_ERROR',
      formatZodErrors(err)
    );
    sendErrorResponse(res, validationError, req.requestId);
    return;
  }

  // 未知错误 - 生产环境不暴露详情
  logger.error({ ...errorLog }, 'Unhandled error occurred');
  
  const isProduction = process.env.NODE_ENV === 'production';
  
  res.status(500).json({
    success: false,
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: isProduction ? '服务器内部错误' : err.message,
      requestId: req.requestId,
      ...(!isProduction && { stack: err.stack }),
    },
  });
}

/**
 * 404 Not Found 处理
 */
export function notFoundHandler(req: Request, res: Response): void {
  res.status(404).json({
    success: false,
    error: {
      code: 'NOT_FOUND',
      message: `路由 ${req.method} ${req.path} 不存在`,
      requestId: req.requestId,
    },
  });
}

/**
 * 发送错误响应
 */
function sendErrorResponse(res: Response, error: AppError, requestId: string): void {
  const response: Record<string, unknown> = {
    success: false,
    error: {
      code: error.code,
      message: error.message,
      requestId,
    },
  };

  // 添加详细信息 (验证错误等)
  if (error.details && Object.keys(error.details).length > 0) {
    (response.error as Record<string, unknown>).details = error.details;
  }

  res.status(error.statusCode).json(response);
}

/**
 * 构建错误日志对象
 */
function buildErrorLog(err: Error | AppError, req: Request): Record<string, unknown> {
  return {
    requestId: req.requestId,
    method: req.method,
    url: req.originalUrl,
    query: req.query,
    params: req.params,
    userId: req.user?.id,
    ip: req.ip,
    userAgent: req.get('user-agent'),
    error: {
      name: err.name,
      message: err.message,
      stack: err.stack,
      ...(isAppError(err) && {
        code: err.code,
        statusCode: err.statusCode,
        details: err.details,
      }),
    },
    responseTime: req.startTime ? Date.now() - req.startTime : undefined,
  };
}

/**
 * 判断是否为 Prisma 错误
 */
function isPrismaError(err: unknown): boolean {
  return (
    err instanceof Error &&
    ('code' in err || err.name === 'PrismaClientKnownRequestError')
  );
}

/**
 * 处理 Prisma 错误
 */
function handlePrismaError(
  err: Error & { code?: string; meta?: Record<string, unknown> },
  res: Response,
  requestId: string,
  req: Request
): void {
  // Prisma 错误码映射
  const errorMap: Record<string, { statusCode: number; code: string; message: string }> = {
    // 唯一约束冲突
    P2002: {
      statusCode: 409,
      code: 'DUPLICATE_ENTRY',
      message: '已存在相同的记录',
    },
    // 记录未找到 (通常不应到达这里)
    P2025: {
      statusCode: 404,
      code: 'RECORD_NOT_FOUND',
      message: '记录不存在',
    },
    // 外键约束失败
    P2003: {
      statusCode: 400,
      code: 'FOREIGN_KEY_VIOLATION',
      message: '关联的记录不存在',
    },
    // 违反检查约束
    P2004: {
      statusCode: 400,
      code: 'BAD_REQUEST',
      message: '数据违反约束条件',
    },
  };

  const mapped = errorMap[err.code as string] || {
    statusCode: 500,
    code: 'DATABASE_QUERY_ERROR',
    message: '数据库操作失败',
  };

  logger.error(
    { requestId, prismaCode: err.code, meta: err.meta, url: req.originalUrl },
    'Prisma error occurred'
  );

  res.status(mapped.statusCode).json({
    success: false,
    error: {
      code: mapped.code,
      message: mapped.message,
      requestId,
      ...(process.env.NODE_ENV !== 'production' && { prismaCode: err.code }),
    },
  });
}

/**
 * 格式化 Zod 验证错误
 */
function formatZodErrors(error: ZodError): Record<string, string> {
  return error.errors.reduce((acc, err) => {
    const path = err.path.join('.') || 'root';
    acc[path] = err.message;
    return acc;
  }, {} as Record<string, string>);
}

/**
 * 异步处理包装器
 * 自动捕获异步函数中的错误并传递给错误中间件
 */
export function asyncHandler<T>(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<T>
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}
