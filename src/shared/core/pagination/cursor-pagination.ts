/**
 * 游标分页 (Cursor-based Pagination)
 * 适用于大数据集和高性能场景
 * 基于 API 设计最佳实践
 */

import { z } from 'zod';

// ===========================================
// 类型定义
// ===========================================

export interface Cursor {
  id: string;
  createdAt?: Date;
  [key: string]: unknown;
}

export interface CursorPaginationOptions {
  limit?: number;
  cursor?: string;
  previousCursor?: string;
}

export interface CursorPaginationResult<T> {
  data: T[];
  pagination: {
    cursor?: string;
    nextCursor?: string;
    previousCursor?: string;
    hasNext: boolean;
    hasPrevious: boolean;
    limit: number;
    total?: number;
  };
}

export interface CursorEncodeOptions {
  fields?: string[];  // 要编码的字段
}

// ===========================================
// 游标编码/解码
// ===========================================

/**
 * 编码游标
 */
export function encodeCursor(data: Cursor, options?: CursorEncodeOptions): string {
  const payload: Cursor = { id: data.id };

  // 只编码指定字段
  if (options?.fields) {
    for (const field of options.fields) {
      if (data[field] !== undefined) {
        payload[field] = data[field];
      }
    }
  } else {
    // 编码所有字段 (排除内部属性)
    for (const [key, value] of Object.entries(data)) {
      if (key !== '__typename' && value !== undefined) {
        payload[key] = value;
      }
    }
  }

  const json = JSON.stringify(payload);
  return Buffer.from(json, 'utf-8').toString('base64url');
}

/**
 * 解码游标
 */
export function decodeCursor<T extends Cursor = Cursor>(cursor: string): T | null {
  try {
    const json = Buffer.from(cursor, 'base64url').toString('utf-8');
    const parsed = JSON.parse(json);

    if (!parsed.id) {
      return null;
    }

    return parsed as T;
  } catch {
    return null;
  }
}

/**
 * 验证游标格式
 */
export function isValidCursor(cursor: string): boolean {
  try {
    const decoded = decodeCursor(cursor);
    return decoded !== null && typeof decoded.id === 'string';
  } catch {
    return false;
  }
}

// ===========================================
// 游标 Schema
// ===========================================

export const cursorPaginationSchema = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const cursorParamsSchema = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  previousCursor: z.string().optional(),
});

// ===========================================
// Prisma 游标分页
// ===========================================

/**
 * 创建 Prisma 游标分页查询
 */
export function createPrismaCursorQuery<T>(options: {
  limit: number;
  cursor?: string;
  previousCursor?: string;
}) {
  const { limit, cursor, previousCursor } = options;
  const decodedCursor = cursor ? decodeCursor<Cursor>(cursor) : undefined;
  const decodedPrevious = previousCursor ? decodeCursor<Cursor>(previousCursor) : undefined;

  return {
    take: limit + 1, // 多取一条用于判断 hasNext
    ...(decodedCursor && {
      skip: 1,
      cursor: { id: decodedCursor.id },
    }),
    ...(decodedPrevious && {
      skip: 1,
      cursor: { id: decodedPrevious.id },
    }),
    orderBy: { createdAt: 'desc' as const },
  };
}

/**
 * 处理 Prisma 游标分页结果
 */
export function processPrismaCursorResult<T>(
  items: T[],
  options: {
    limit: number;
    cursor?: string;
    previousCursor?: string;
    total?: number;
    encodeFields?: string[];
  }
): CursorPaginationResult<T> {
  const { limit, cursor, previousCursor, total, encodeFields } = options;

  // 检查是否有下一页
  const hasNext = items.length > limit;
  const data = hasNext ? items.slice(0, -1) : items;

  // 生成游标
  let nextCursor: string | undefined;
  let prevCursor: string | undefined;

  if (data.length > 0) {
    const lastItem = data[data.length - 1] as unknown as Cursor;
    const firstItem = data[0] as unknown as Cursor;

    if (hasNext) {
      nextCursor = encodeCursor(lastItem, { fields: encodeFields });
    }
    
    if (cursor || previousCursor) {
      prevCursor = encodeCursor(firstItem, { fields: encodeFields });
    }
  }

  return {
    data,
    pagination: {
      cursor,
      nextCursor,
      previousCursor: prevCursor,
      hasNext,
      hasPrevious: !!previousCursor || !!cursor,
      limit,
      total,
    },
  };
}

// ===========================================
// 通用游标分页
// ===========================================

/**
 * 为任意数组创建游标分页
 */
export function createCursorPagination<T extends Cursor>(
  items: T[],
  options: CursorPaginationOptions & { encodeFields?: string[] }
): CursorPaginationResult<T> {
  const { limit = 20, cursor, previousCursor } = options;
  const decodedCursor = cursor ? decodeCursor<Cursor>(cursor) : undefined;
  const decodedPrevious = previousCursor ? decodeCursor<Cursor>(previousCursor) : undefined;

  let startIndex = 0;
  let slicedItems = items;

  // 根据游标找到起始位置
  if (decodedCursor) {
    const cursorIndex = items.findIndex((item) => item.id === decodedCursor.id);
    if (cursorIndex !== -1) {
      startIndex = cursorIndex + 1;
    }
  } else if (decodedPrevious) {
    const prevIndex = items.findIndex((item) => item.id === decodedPrevious.id);
    if (prevIndex !== -1) {
      startIndex = Math.max(0, prevIndex - limit + 1);
    }
  }

  // 获取数据
  slicedItems = items.slice(startIndex, startIndex + limit + 1);

  const hasNext = slicedItems.length > limit;
  const data = hasNext ? slicedItems.slice(0, -1) : slicedItems;

  return {
    data,
    pagination: {
      cursor,
      nextCursor: hasNext && data.length > 0 ? encodeCursor(data[data.length - 1], { fields: options.encodeFields }) : undefined,
      previousCursor: previousCursor || (cursor ? encodeCursor(data[0], { fields: options.encodeFields }) : undefined),
      hasNext,
      hasPrevious: !!previousCursor || !!cursor,
      limit,
      total: items.length,
    },
  };
}

// ===========================================
// 辅助函数
// ===========================================

/**
 * 生成 Link Header (用于 RESTful 分页)
 */
export function generateLinkHeader(baseUrl: string, pagination: CursorPaginationResult<unknown>['pagination']): string {
  const links: string[] = [];

  if (pagination.nextCursor) {
    links.push(`<${baseUrl}?cursor=${pagination.nextCursor}&limit=${pagination.limit}>; rel="next"`);
  }

  if (pagination.previousCursor) {
    links.push(`<${baseUrl}?cursor=${pagination.previousCursor}&limit=${pagination.limit}>; rel="prev"`);
  }

  // 添加 first 和 last
  links.push(`<${baseUrl}?limit=${pagination.limit}>; rel="first"`);

  return links.join(', ');
}

/**
 * 解析 Accept-Language Header
 */
export function parseAcceptLanguage(header: string): Array<{ lang: string; q: number }> {
  return header
    .split(',')
    .map((part) => {
      const [lang, q] = part.trim().split(';q=');
      return {
        lang: lang.trim(),
        q: q ? parseFloat(q) : 1,
      };
    })
    .sort((a, b) => b.q - a.q);
}

// ===========================================
// 导出
// ===========================================

export default {
  encodeCursor,
  decodeCursor,
  isValidCursor,
  createPrismaCursorQuery,
  processPrismaCursorResult,
  createCursorPagination,
  generateLinkHeader,
  parseAcceptLanguage,
  cursorPaginationSchema,
  cursorParamsSchema,
};
