/**
 * 分页工具类
 */

import { Request } from 'express';

// ===========================================
// 分页类型定义
// ===========================================

export interface PaginationOptions {
  page: number;
  limit: number;
  total: number;
}

export interface PaginatedResult<T> {
  data: T[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNext: boolean;
    hasPrev: boolean;
  };
}

export interface CursorPaginationOptions {
  cursor?: string;
  limit: number;
}

export interface CursorPaginatedResult<T> {
  data: T[];
  cursor: {
    next?: string;
    hasMore: boolean;
  };
}

// ===========================================
// 分页工具函数
// ===========================================

/**
 * 验证并标准化分页参数
 */
export function normalizePagination(
  page?: number | string,
  limit?: number | string
): { page: number; limit: number } {
  let normalizedPage = 1;
  let normalizedLimit = 20;

  if (page !== undefined) {
    normalizedPage = typeof page === 'string' ? parseInt(page, 10) : page;
    normalizedPage = isNaN(normalizedPage) || normalizedPage < 1 ? 1 : normalizedPage;
  }

  if (limit !== undefined) {
    normalizedLimit = typeof limit === 'string' ? parseInt(limit, 10) : limit;
    normalizedLimit = isNaN(normalizedLimit) || normalizedLimit < 1 ? 20 : normalizedLimit;
    normalizedLimit = Math.min(normalizedLimit, 100); // 最大 100
  }

  return { page: normalizedPage, limit: normalizedLimit };
}

/**
 * 计算分页偏移量
 */
export function getOffset(page: number, limit: number): number {
  return (page - 1) * limit;
}

/**
 * 构建分页结果
 */
export function buildPaginatedResult<T>(
  data: T[],
  options: PaginationOptions
): PaginatedResult<T> {
  const { page, limit, total } = options;
  const totalPages = Math.ceil(total / limit);

  return {
    data,
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasNext: page < totalPages,
      hasPrev: page > 1,
    },
  };
}

/**
 * 从请求中解析分页参数
 */
export function parsePaginationFromRequest(req: Request): {
  page: number;
  limit: number;
  skip: number;
} {
  const { page = '1', limit = '20' } = req.query as Record<string, string>;
  const { page: normalizedPage, limit: normalizedLimit } = normalizePagination(page, limit);

  return {
    page: normalizedPage,
    limit: normalizedLimit,
    skip: getOffset(normalizedPage, normalizedLimit),
  };
}

/**
 * 构建排序参数 (Prisma)
 */
export function buildOrderBy<T extends Record<string, unknown>>(
  orderBy?: string | string[],
  order?: 'asc' | 'desc' | ('asc' | 'desc')[]
): Record<string, 'asc' | 'desc'> | undefined {
  if (!orderBy) return undefined;

  const fields = Array.isArray(orderBy) ? orderBy : [orderBy];
  const orders = Array.isArray(order) ? order : [order];

  const result: Record<string, 'asc' | 'desc'> = {};
  
  fields.forEach((field, index) => {
    const orderValue = orders[index] || orders[0] || 'asc';
    if (field) {
      result[field] = orderValue;
    }
  });

  return Object.keys(result).length > 0 ? result : undefined;
}

/**
 * 构建 Prisma Where 条件
 */
export function buildPrismaWhere<T extends Record<string, unknown>>(
  filters: T,
  searchFields?: (keyof T)[]
): T {
  const where: Record<string, unknown> = { ...filters };

  // 移除分页和排序参数
  delete where.page;
  delete where.limit;
  delete where.orderBy;
  delete where.order;

  // 处理搜索
  if (where.search && searchFields && searchFields.length > 0) {
    const search = String(where.search);
    delete where.search;
    
    where.OR = searchFields.map((field) => ({
      [field]: { contains: search, mode: 'insensitive' as const },
    }));
  }

  return where as T;
}

// ===========================================
// 游标分页 (用于大数据量)
// ===========================================

/**
 * 解析游标分页参数
 */
export function parseCursorPagination(req: Request, defaultLimit = 20): CursorPaginationOptions {
  const { cursor, limit = String(defaultLimit) } = req.query as Record<string, string>;
  
  let parsedLimit = parseInt(limit, 10);
  parsedLimit = isNaN(parsedLimit) || parsedLimit < 1 ? defaultLimit : Math.min(parsedLimit, 100);

  return {
    cursor,
    limit: parsedLimit,
  };
}

/**
 * 解码游标
 */
export function decodeCursor(cursor: string): { id: string; createdAt?: string } | null {
  try {
    const decoded = Buffer.from(cursor, 'base64').toString('utf-8');
    return JSON.parse(decoded);
  } catch {
    return null;
  }
}

/**
 * 编码游标
 */
export function encodeCursor(data: { id: string; createdAt?: Date | string }): string {
  const cursor = {
    id: data.id,
    createdAt: data.createdAt instanceof Date 
      ? data.createdAt.toISOString() 
      : data.createdAt,
  };
  return Buffer.from(JSON.stringify(cursor)).toString('base64');
}

/**
 * 构建游标分页结果
 */
export function buildCursorPaginatedResult<T>(
  data: T[],
  options: CursorPaginationOptions,
  getCursorData: (item: T) => { id: string; createdAt?: Date | string }
): CursorPaginatedResult<T> {
  const { limit } = options;
  const hasMore = data.length > limit;
  
  if (hasMore) {
    data = data.slice(0, limit);
  }

  const lastItem = data[data.length - 1];
  const nextCursor = lastItem 
    ? encodeCursor(getCursorData(lastItem)) 
    : undefined;

  return {
    data,
    cursor: {
      next: hasMore ? nextCursor : undefined,
      hasMore,
    },
  };
}

// ===========================================
// 响应格式化
// ===========================================

/**
 * 格式化分页响应 (API 响应)
 */
export function formatPaginatedResponse<T>(
  data: T[],
  options: PaginationOptions
) {
  const result = buildPaginatedResult(data, options);

  return {
    success: true,
    data: result.data,
    ...result.pagination,
  };
}

/**
 * 格式化游标分页响应
 */
export function formatCursorPaginatedResponse<T>(
  result: CursorPaginatedResult<T>
) {
  return {
    success: true,
    data: result.data,
    cursor: result.cursor,
  };
}
