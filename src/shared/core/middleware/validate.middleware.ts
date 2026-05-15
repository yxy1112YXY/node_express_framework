import { Request, Response, NextFunction } from 'express';
import { ZodSchema, ZodError } from 'zod';
import { ValidationError } from '../errors/app-error.js';

/**
 * 验证请求体
 */
export function validateBody<T>(schema: ZodSchema<T>) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      const validated = schema.parse(req.body);
      req.validatedBody = validated;
      next();
    } catch (error) {
      if (error instanceof ZodError) {
        const details = formatZodErrors(error);
        next(new ValidationError('请求参数验证失败', details));
      } else {
        next(error);
      }
    }
  };
}

/**
 * 验证查询参数
 */
export function validateQuery<T>(schema: ZodSchema<T>) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      const validated = schema.parse(req.query);
      req.validatedQuery = validated;
      next();
    } catch (error) {
      if (error instanceof ZodError) {
        const details = formatZodErrors(error);
        next(new ValidationError('查询参数验证失败', details));
      } else {
        next(error);
      }
    }
  };
}

/**
 * 验证路由参数
 */
export function validateParams<T>(schema: ZodSchema<T>) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      const validated = schema.parse(req.params);
      req.validatedParams = validated;
      next();
    } catch (error) {
      if (error instanceof ZodError) {
        const details = formatZodErrors(error);
        next(new ValidationError('路径参数验证失败', details));
      } else {
        next(error);
      }
    }
  };
}

/**
 * 验证 Headers
 */
export function validateHeaders<T>(schema: ZodSchema<T>) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      const validated = schema.parse(req.headers);
      req.validatedHeaders = validated;
      next();
    } catch (error) {
      if (error instanceof ZodError) {
        const details = formatZodErrors(error);
        next(new ValidationError('请求头验证失败', details));
      } else {
        next(error);
      }
    }
  };
}

/**
 * 格式化 Zod 错误
 */
function formatZodErrors(error: ZodError): Record<string, string> {
  return error.errors.reduce((acc, err) => {
    const path = err.path.join('.') || 'root';
    acc[path] = err.message;
    return acc;
  }, {} as Record<string, string>);
}

// 扩展 Express Request 类型
declare global {
  namespace Express {
    interface Request {
      validatedBody?: Record<string, unknown>;
      validatedQuery?: Record<string, unknown>;
      validatedParams?: Record<string, unknown>;
      validatedHeaders?: Record<string, unknown>;
    }
  }
}
