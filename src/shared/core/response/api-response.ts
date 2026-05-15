/**
 * 统一 API 响应格式
 * 
 * 提供类型安全的响应构建方法
 */

/**
 * 基础响应接口
 */
interface BaseResponse {
  success: boolean;
  requestId?: string;
}

/**
 * 成功响应数据
 */
interface SuccessData<T = unknown> extends BaseResponse {
  success: true;
  data: T;
  message?: string;
  meta?: PaginationMeta;
}

/**
 * 错误响应数据
 */
interface ErrorData extends BaseResponse {
  success: false;
  error: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
    requestId?: string;
  };
}

/**
 * 分页元数据
 */
export interface PaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  hasNext: boolean;
  hasPrev: boolean;
}

/**
 * API 响应类型
 */
export type ApiResponse<T = unknown> = SuccessData<T> | ErrorData;

/**
 * 统一响应帮助类
 * 提供流畅的响应构建方法
 */
export class ApiResult {
  private response: Record<string, unknown>;

  private constructor() {
    this.response = {};
  }

  /**
   * 创建成功响应
   */
  static ok<T>(data: T, message?: string): ApiResult {
    const result = new ApiResult();
    result.response = {
      success: true,
      data,
      ...(message && { message }),
    };
    return result;
  }

  /**
   * 创建成功响应 (201 Created)
   */
  static created<T>(data: T, message?: string): ApiResult {
    const result = new ApiResult();
    result.response = {
      success: true,
      data,
      message: message || '创建成功',
    };
    return result;
  }

  /**
   * 创建分页响应
   */
  static paginated<T>(
    data: T,
    pagination: { page: number; pageSize: number; total: number },
    message?: string
  ): ApiResult {
    const { page, pageSize, total } = pagination;
    const totalPages = Math.ceil(total / pageSize);

    const result = new ApiResult();
    result.response = {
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
    return result;
  }

  /**
   * 添加请求 ID
   */
  withRequestId(requestId: string): ApiResult {
    this.response.requestId = requestId;
    return this;
  }

  /**
   * 添加元数据
   */
  withMeta(meta: Record<string, unknown>): ApiResult {
    this.response.meta = {
      ...(this.response.meta as Record<string, unknown>),
      ...meta,
    };
    return this;
  }

  /**
   * 转为 JSON 对象
   */
  toJSON(): Record<string, unknown> {
    return { ...this.response };
  }
}

/**
 * 响应格式化工具函数
 * 提供静态方法作为快捷方式
 */
export const res = {
  /**
   * 成功响应
   */
  ok<T>(data: T, message?: string) {
    return ApiResult.ok(data, message);
  },

  /**
   * 创建成功响应
   */
  created<T>(data: T, message?: string) {
    return ApiResult.created(data, message);
  },

  /**
   * 分页成功响应
   */
  paginated<T>(
    data: T,
    pagination: { page: number; pageSize: number; total: number },
    message?: string
  ) {
    return ApiResult.paginated(data, pagination, message);
  },

  /**
   * 无内容响应 (204)
   */
  noContent() {
    return {
      success: true,
    };
  },
};

/**
 * Express Response 类型扩展
 */
declare global {
  namespace Express {
    interface Response {
      /**
       * 发送成功响应
       */
      ok<T>(data: T, message?: string): this;
      
      /**
       * 发送创建成功响应 (201)
       */
      created<T>(data: T, message?: string): this;
      
      /**
       * 发送分页响应
       */
      paginated<T>(
        data: T,
        pagination: { page: number; pageSize: number; total: number },
        message?: string
      ): this;
      
      /**
       * 发送无内容响应 (204)
       */
      noContent(): this;
    }
  }
}

// 为 Response 添加方法
export function initResponseExtensions(): void {
  Response.prototype.ok = function<T>(data: T, message?: string) {
    return this.status(200).json(ApiResult.ok(data, message).toJSON());
  };

  Response.prototype.created = function<T>(data: T, message?: string) {
    return this.status(201).json(ApiResult.created(data, message).toJSON());
  };

  Response.prototype.paginated = function<T>(
    data: T,
    pagination: { page: number; pageSize: number; total: number },
    message?: string
  ) {
    return this.status(200).json(
      ApiResult.paginated(data, pagination, message).toJSON()
    );
  };

  Response.prototype.noContent = function() {
    return this.status(204).send();
  };
}
