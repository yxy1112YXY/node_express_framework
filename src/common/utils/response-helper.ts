import { Response } from 'express';
import { ApiResponse, PaginationMeta } from '@/types';

/**
 * 响应帮助类
 * 提供统一的响应方法
 */
export class ResponseHelper {
  constructor(private res: Response) {}

  /**
   * 发送成功响应
   */
  success<T>(data?: T, message?: string): Response {
    const response: ApiResponse<T> = {
      success: true,
      data,
      message: message || '操作成功',
    };
    return this.res.status(200).json(response);
  }

  /**
   * 发送创建成功响应 (201)
   */
  created<T>(data?: T, message?: string): Response {
    const response: ApiResponse<T> = {
      success: true,
      data,
      message: message || '创建成功',
    };
    return this.res.status(201).json(response);
  }

  /**
   * 发送分页响应
   */
  paginated<T>(
    data: T,
    meta: Omit<PaginationMeta, 'totalPages' | 'hasNext' | 'hasPrev'>,
    message?: string
  ): Response {
    const { page, pageSize, total } = meta;
    const totalPages = Math.ceil(total / pageSize);

    const response: ApiResponse<T> = {
      success: true,
      data,
      message: message || '获取成功',
      meta: {
        page,
        pageSize,
        total,
        totalPages,
        hasNext: page < totalPages,
        hasPrev: page > 1,
      },
    };
    return this.res.status(200).json(response);
  }

  /**
   * 发送无内容响应 (204)
   */
  noContent(): Response {
    return this.res.status(204).send();
  }

  /**
   * 重定向响应
   */
  redirect(url: string): Response {
    return this.res.redirect(url);
  }

  /**
   * 下载文件响应
   */
  download(
    filePath: string,
    filename?: string,
    mimeType?: string
  ): Response {
    this.res.setHeader('Content-Disposition', `attachment; filename="${filename || ''}"`);
    if (mimeType) {
      this.res.setHeader('Content-Type', mimeType);
    }
    return this.res.sendFile(filePath);
  }
}

/**
 * 创建响应帮助实例
 */
export function response(res: Response): ResponseHelper {
  return new ResponseHelper(res);
}

// Express Response 类型扩展
declare global {
  interface Response {
    success<T>(data?: T, message?: string): Response;
    created<T>(data?: T, message?: string): Response;
    paginated<T>(
      data: T,
      meta: Omit<PaginationMeta, 'totalPages' | 'hasNext' | 'hasPrev'>,
      message?: string
    ): Response;
  }
}
