/**
 * 统一 API 响应包装器
 * 提供一致的 API 响应格式
 * 基于 RESTful API 最佳实践
 */

import { Response } from 'express';

// ===========================================
// 响应元数据
// ===========================================

export interface ResponseMeta {
  timestamp: string;
  requestId?: string;
  version?: string;
  locale?: string;
}

export interface PaginationMeta extends ResponseMeta {
  pagination?: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNext: boolean;
    hasPrevious: boolean;
  };
}

export interface CursorPaginationMeta extends ResponseMeta {
  pagination?: {
    cursor?: string;
    nextCursor?: string;
    previousCursor?: string;
    hasNext: boolean;
    hasPrevious: boolean;
    limit: number;
    total?: number;
  };
}

// ===========================================
// 成功响应
// ===========================================

/**
 * 发送成功响应
 */
export function ok<T>(res: Response, data?: T, meta?: ResponseMeta): Response {
  return res.status(200).json({
    success: true,
    data,
    meta: buildMeta(meta),
  });
}

/**
 * 发送创建成功响应 (201)
 */
export function created<T>(res: Response, data?: T, meta?: ResponseMeta): Response {
  return res.status(201).json({
    success: true,
    data,
    meta: buildMeta(meta),
  });
}

/**
 * 发送无内容响应 (204)
 */
export function noContent(res: Response): Response {
  return res.status(204).send();
}

/**
 * 发送接受响应 (202) - 用于异步处理
 */
export function accepted<T>(res: Response, data?: T, meta?: ResponseMeta): Response {
  return res.status(202).json({
    success: true,
    data,
    meta: buildMeta(meta),
  });
}

// ===========================================
// 分页响应
// ===========================================

/**
 * 发送分页响应
 */
export function paginated<T>(
  res: Response,
  data: T[],
  pagination: {
    page: number;
    limit: number;
    total: number;
  },
  meta?: ResponseMeta
): Response {
  const totalPages = Math.ceil(pagination.total / pagination.limit);

  return res.status(200).json({
    success: true,
    data,
    meta: {
      ...buildMeta(meta),
      pagination: {
        page: pagination.page,
        limit: pagination.limit,
        total: pagination.total,
        totalPages,
        hasNext: pagination.page < totalPages,
        hasPrevious: pagination.page > 1,
      },
    },
  });
}

/**
 * 发送游标分页响应
 */
export function cursorPaginated<T>(
  res: Response,
  data: T[],
  pagination: {
    cursor?: string;
    nextCursor?: string;
    previousCursor?: string;
    limit: number;
    total?: number;
    hasNext: boolean;
    hasPrevious: boolean;
  },
  meta?: ResponseMeta
): Response {
  return res.status(200).json({
    success: true,
    data,
    meta: {
      ...buildMeta(meta),
      pagination: {
        cursor: pagination.cursor,
        nextCursor: pagination.nextCursor,
        previousCursor: pagination.previousCursor,
        limit: pagination.limit,
        total: pagination.total,
        hasNext: pagination.hasNext,
        hasPrevious: pagination.hasPrevious,
      },
    },
  });
}

// ===========================================
// 错误响应
// ===========================================

export interface ErrorDetail {
  field?: string;
  code: string;
  message: string;
  value?: unknown;
}

export interface ErrorResponse {
  success: false;
  error: {
    code: string;
    message: string;
    details?: ErrorDetail[];
  };
  meta: ResponseMeta;
}

/**
 * 发送客户端错误响应 (400)
 */
export function badRequest<T>(
  res: Response,
  error: {
    code?: string;
    message: string;
    details?: ErrorDetail[];
  },
  meta?: ResponseMeta
): Response {
  const response: ErrorResponse = {
    success: false,
    error: {
      code: error.code || 'BAD_REQUEST',
      message: error.message,
      details: error.details,
    },
    meta: buildMeta(meta),
  };

  return res.status(400).json(response);
}

/**
 * 发送未授权响应 (401)
 */
export function unauthorized<T>(
  res: Response,
  error: {
    code?: string;
    message?: string;
  } = {},
  meta?: ResponseMeta
): Response {
  return res.status(401).json({
    success: false,
    error: {
      code: error.code || 'UNAUTHORIZED',
      message: error.message || 'Authentication required',
    },
    meta: buildMeta(meta),
  });
}

/**
 * 发送禁止响应 (403)
 */
export function forbidden<T>(
  res: Response,
  error: {
    code?: string;
    message?: string;
  } = {},
  meta?: ResponseMeta
): Response {
  return res.status(403).json({
    success: false,
    error: {
      code: error.code || 'FORBIDDEN',
      message: error.message || 'Access denied',
    },
    meta: buildMeta(meta),
  });
}

/**
 * 发送未找到响应 (404)
 */
export function notFound<T>(
  res: Response,
  error: {
    code?: string;
    message?: string;
    resource?: string;
  } = {},
  meta?: ResponseMeta
): Response {
  return res.status(404).json({
    success: false,
    error: {
      code: error.code || 'NOT_FOUND',
      message: error.message || `${error.resource || 'Resource'} not found`,
    },
    meta: buildMeta(meta),
  });
}

/**
 * 发送冲突响应 (409)
 */
export function conflict<T>(
  res: Response,
  error: {
    code?: string;
    message?: string;
  } = {},
  meta?: ResponseMeta
): Response {
  return res.status(409).json({
    success: false,
    error: {
      code: error.code || 'CONFLICT',
      message: error.message || 'Resource conflict',
    },
    meta: buildMeta(meta),
  });
}

/**
 * 发送太多请求响应 (429)
 */
export function tooManyRequests<T>(
  res: Response,
  error: {
    code?: string;
    message?: string;
    retryAfter?: number;
  } = {},
  meta?: ResponseMeta
): Response {
  const response = res.status(429).json({
    success: false,
    error: {
      code: error.code || 'RATE_LIMIT_EXCEEDED',
      message: error.message || 'Too many requests',
    },
    meta: buildMeta(meta),
  });

  if (error.retryAfter) {
    res.setHeader('Retry-After', String(error.retryAfter));
  }

  return response;
}

/**
 * 发送服务器错误响应 (500)
 */
export function serverError<T>(
  res: Response,
  error: {
    code?: string;
    message?: string;
  } = {},
  meta?: ResponseMeta
): Response {
  const isProduction = process.env.NODE_ENV === 'production';

  return res.status(500).json({
    success: false,
    error: {
      code: error.code || 'INTERNAL_SERVER_ERROR',
      message: isProduction ? 'Internal server error' : error.message,
    },
    meta: buildMeta(meta),
  });
}

// ===========================================
// 辅助函数
// ===========================================

/**
 * 构建响应元数据
 */
function buildMeta(extra?: ResponseMeta): ResponseMeta {
  return {
    timestamp: new Date().toISOString(),
    ...extra,
  };
}

/**
 * 从 Express Response 获取请求 ID
 */
export function getRequestMeta(res: Response): ResponseMeta {
  const requestId = res.locals?.requestId || (res.req as any)?.requestId;
  return {
    timestamp: new Date().toISOString(),
    requestId,
  };
}

// ===========================================
// 响应转换器
// ===========================================

/**
 * 转换分页结果
 */
export function transformPagination<T>(
  items: T[],
  options: {
    page: number;
    limit: number;
    total: number;
  }
) {
  const totalPages = Math.ceil(options.total / options.limit);

  return {
    data: items,
    pagination: {
      page: options.page,
      limit: options.limit,
      total: options.total,
      totalPages,
      hasNext: options.page < totalPages,
      hasPrevious: options.page > 1,
    },
  };
}

/**
 * 转换游标分页结果
 */
export function transformCursorPagination<T>(
  items: T[],
  options: {
    cursor?: string;
    nextCursor?: string;
    previousCursor?: string;
    limit: number;
    total?: number;
    hasNext: boolean;
    hasPrevious: boolean;
  }
) {
  return {
    data: items,
    pagination: {
      cursor: options.cursor,
      nextCursor: options.nextCursor,
      previousCursor: options.previousCursor,
      limit: options.limit,
      total: options.total,
      hasNext: options.hasNext,
      hasPrevious: options.hasPrevious,
    },
  };
}

// ===========================================
// 导出
// ===========================================

export default {
  ok,
  created,
  noContent,
  accepted,
  paginated,
  cursorPaginated,
  badRequest,
  unauthorized,
  forbidden,
  notFound,
  conflict,
  tooManyRequests,
  serverError,
  transformPagination,
  transformCursorPagination,
  getRequestMeta,
};
