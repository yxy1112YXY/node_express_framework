import { Request, Response, NextFunction } from 'express';
import { AppError, isAppError, formatError } from '@/common/utils/app-error';

/**
 * 全局错误处理中间件
 * 
 * 错误处理流程:
 * 1. 区分可预期错误 (AppError) 和未知错误
 * 2. 可预期错误返回结构化响应
 * 3. 未知错误记录日志后返回通用错误信息
 * 4. 生产环境不暴露详细错误信息
 */
export function errorMiddleware(
  err: Error | AppError,
  req: Request,
  res: Response,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _next: NextFunction
): void {
  // 记录错误日志
  logError(err, req);

  // 可预期的应用错误
  if (isAppError(err)) {
    res.status(err.statusCode).json(formatError(err));
    return;
  }

  // Prisma 错误处理
  if (isPrismaError(err)) {
    handlePrismaError(err, res);
    return;
  }

  // 未知错误 - 生产环境不暴露详情
  const isProduction = process.env.NODE_ENV === 'production';
  
  res.status(500).json({
    success: false,
    error: {
      code: 'INTERNAL_ERROR',
      message: isProduction ? '服务器内部错误' : err.message,
      ...(!isProduction && { stack: err.stack }),
    },
  });
}

/**
 * 404 处理中间件
 */
export function notFoundMiddleware(
  req: Request,
  res: Response
): void {
  res.status(404).json({
    success: false,
    error: {
      code: 'NOT_FOUND',
      message: `路由 ${req.method} ${req.path} 不存在`,
    },
  });
}

/**
 * 记录错误日志
 */
function logError(err: Error | AppError, req: Request): void {
  const logData = {
    method: req.method,
    path: req.path,
    query: req.query,
    userId: req.user?.id,
    ip: req.ip,
    userAgent: req.get('user-agent'),
    error: {
      name: err.name,
      message: err.message,
      stack: err.stack,
    },
  };

  if (err instanceof AppError && err.statusCode >= 500) {
    console.error('🚨 Server Error:', JSON.stringify(logData, null, 2));
  } else if (err instanceof AppError) {
    console.warn('⚠️ Client Error:', JSON.stringify(logData, null, 2));
  } else {
    console.error('💥 Unhandled Error:', JSON.stringify(logData, null, 2));
  }
}

/**
 * 判断是否为 Prisma 错误
 */
function isPrismaError(err: unknown): boolean {
  return err instanceof Error && err.name === 'PrismaClientKnownRequestError';
}

/**
 * 处理 Prisma 错误
 */
function handlePrismaError(err: Error & { code?: string }, res: Response): void {
  // Prisma 错误码映射
  const errorMap: Record<string, { statusCode: number; code: string; message: string }> = {
    // 唯一约束冲突
    'P2002': {
      statusCode: 409,
      code: 'CONFLICT',
      message: '已存在相同的记录',
    },
    // 记录未找到
    'P2025': {
      statusCode: 404,
      code: 'NOT_FOUND',
      message: '记录不存在',
    },
    // 外键约束失败
    'P2003': {
      statusCode: 400,
      code: 'BAD_REQUEST',
      message: '关联的记录不存在',
    },
  };

  const mapped = errorMap[err.code as string] || {
    statusCode: 500,
    code: 'DATABASE_ERROR',
    message: '数据库操作失败',
  };

  res.status(mapped.statusCode).json({
    success: false,
    error: {
      code: mapped.code,
      message: mapped.message,
      ...(process.env.NODE_ENV !== 'production' && { prismaCode: err.code }),
    },
  });
}
