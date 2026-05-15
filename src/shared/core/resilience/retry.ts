/**
 * 重试机制 (Retry)
 * 带指数退避和抖动的智能重试
 * 基于生产级最佳实践
 */

import { logger } from '../utils/logger.js';

// ===========================================
// 类型定义
// ===========================================

export interface RetryOptions {
  maxAttempts?: number;          // 最大尝试次数 (默认: 3)
  initialDelay?: number;        // 初始延迟 ms (默认: 1000)
  maxDelay?: number;            // 最大延迟 ms (默认: 30000)
  factor?: number;              // 退避因子 (默认: 2)
  jitter?: number;               // 抖动因子 0-1 (默认: 0.1)
  shouldRetry?: (error: any) => boolean; // 判断是否重试
  onRetry?: (attempt: number, error: any, delay: number) => void; // 重试回调
}

export interface RetryResult<T> {
  success: boolean;
  result?: T;
  attempts: number;
  totalTime: number;
  errors: Error[];
}

// ===========================================
// 预定义的重试策略
// ===========================================

export const RetryStrategies = {
  /**
   * 快速重试 - 适合网络抖动
   */
  fast: {
    maxAttempts: 3,
    initialDelay: 100,
    maxDelay: 1000,
    factor: 2,
    jitter: 0.1,
  } as RetryOptions,

  /**
   * 标准重试 - 适合大多数情况
   */
  standard: {
    maxAttempts: 3,
    initialDelay: 1000,
    maxDelay: 10000,
    factor: 2,
    jitter: 0.2,
  } as RetryOptions,

  /**
   * 缓慢重试 - 适合外部服务调用
   */
  slow: {
    maxAttempts: 5,
    initialDelay: 2000,
    maxDelay: 30000,
    factor: 2,
    jitter: 0.3,
  } as RetryOptions,

  /**
   * 仅重试瞬态错误
   */
  transientOnly: {
    maxAttempts: 3,
    initialDelay: 1000,
    maxDelay: 10000,
    factor: 2,
    jitter: 0.1,
    shouldRetry: isTransientError,
  } as RetryOptions,
};

// ===========================================
// 错误类型判断
// ===========================================

/**
 * 判断是否为瞬态错误 (可能通过重试恢复)
 */
export function isTransientError(error: any): boolean {
  if (!error) return false;

  // 网络错误
  if (error.code === 'ECONNRESET' || 
      error.code === 'ECONNREFUSED' || 
      error.code === 'ETIMEDOUT' ||
      error.code === 'ENOTFOUND' ||
      error.code === 'NETWORK_ERROR') {
    return true;
  }

  // HTTP 状态码 (5xx, 429)
  if (error.status || error.statusCode) {
    const status = error.status || error.statusCode;
    return status >= 500 || status === 429;
  }

  // 特定错误码
  if (error.code) {
    const transientCodes = [
      'RESOURCE_EXHAUSTED',      // gRPC
      'UNAVAILABLE',
      'DEADLINE_EXCEEDED',
      'TRY_AGAIN',
      'TEMPORARILY_UNAVAILABLE',
      'EBUSY',                   // 系统忙
      'EAGAIN',                  // 再次尝试
    ];
    if (transientCodes.includes(error.code)) {
      return true;
    }
  }

  // 数据库瞬态错误
  if (error.name === 'PrismaClientKnownRequestError') {
    const prismaTransientCodes = ['P2021', 'P2023', 'P2034', 'P2037'];
    if (prismaTransientCodes.includes(error.code)) {
      return true;
    }
  }

  return false;
}

/**
 * 判断是否为永久性错误 (不应重试)
 */
export function isPermanentError(error: any): boolean {
  if (!error) return false;

  // 客户端错误 (4xx, 除 429)
  if (error.status || error.statusCode) {
    const status = error.status || error.statusCode;
    return status >= 400 && status < 500 && status !== 429;
  }

  // 验证错误
  if (error.name === 'ValidationError' || error.code === 'VALIDATION_ERROR') {
    return true;
  }

  // 认证错误
  if (error.code === 'UNAUTHORIZED' || error.status === 401) {
    return true;
  }

  // 权限错误
  if (error.code === 'FORBIDDEN' || error.status === 403) {
    return true;
  }

  // 资源不存在
  if (error.code === 'NOT_FOUND' || error.status === 404) {
    return true;
  }

  return false;
}

// ===========================================
// 核心重试函数
// ===========================================

/**
 * 异步重试包装器
 */
export async function retry<T>(
  operation: () => Promise<T>,
  options: RetryOptions = {}
): Promise<T> {
  const {
    maxAttempts = 3,
    initialDelay = 1000,
    maxDelay = 30000,
    factor = 2,
    jitter = 0.1,
    shouldRetry = () => true,
    onRetry,
  } = options;

  let lastError: any;
  let delay = initialDelay;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;

      // 如果是不应重试的错误，直接抛出
      if (isPermanentError(error)) {
        logger.debug({ attempt, error: error.message }, 'Permanent error, not retrying');
        throw error;
      }

      // 如果已达到最大尝试次数
      if (attempt >= maxAttempts) {
        logger.warn({ attempt, maxAttempts, error: error.message }, 'Max retry attempts reached');
        throw error;
      }

      // 检查是否应该重试
      if (!shouldRetry(error)) {
        logger.debug({ attempt, error: error.message }, 'shouldRetry returned false');
        throw error;
      }

      // 计算延迟
      const actualDelay = calculateDelay(delay, jitter, maxDelay);
      
      logger.debug({
        attempt,
        maxAttempts,
        delay: actualDelay,
        error: error.message,
      }, 'Retrying operation');

      if (onRetry) {
        onRetry(attempt, error, actualDelay);
      }

      // 等待后重试
      await sleep(actualDelay);

      // 更新延迟 (指数退避)
      delay = Math.min(delay * factor, maxDelay);
    }
  }

  throw lastError;
}

/**
 * 带结果的异步重试
 */
export async function retryWithResult<T>(
  operation: () => Promise<T>,
  options: RetryOptions = {}
): Promise<RetryResult<T>> {
  const startTime = Date.now();
  const errors: Error[] = [];
  
  const {
    maxAttempts = 3,
    initialDelay = 1000,
    maxDelay = 30000,
    factor = 2,
    jitter = 0.1,
    shouldRetry = () => true,
    onRetry,
  } = options;

  let delay = initialDelay;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const result = await operation();
      return {
        success: true,
        result,
        attempts: attempt,
        totalTime: Date.now() - startTime,
        errors,
      };
    } catch (error) {
      errors.push(error as Error);

      if (isPermanentError(error) || attempt >= maxAttempts || !shouldRetry(error)) {
        return {
          success: false,
          attempts: attempt,
          totalTime: Date.now() - startTime,
          errors,
        };
      }

      const actualDelay = calculateDelay(delay, jitter, maxDelay);
      
      if (onRetry) {
        onRetry(attempt, error, actualDelay);
      }

      await sleep(actualDelay);
      delay = Math.min(delay * factor, maxDelay);
    }
  }

  return {
    success: false,
    attempts: maxAttempts,
    totalTime: Date.now() - startTime,
    errors,
  };
}

/**
 * 并行重试 (多个操作同时执行，失败则重试全部)
 */
export async function retryAll<T>(
  operations: Array<() => Promise<T>>,
  options: RetryOptions = {}
): Promise<T[]> {
  const results = await retry(async () => {
    return Promise.all(operations.map((op) => op()));
  }, options);
  return results;
}

/**
 * 批量重试 (逐个执行，收集所有结果)
 */
export async function retryEach<T>(
  operations: Array<() => Promise<T>>,
  options: RetryOptions = {}
): Promise<Array<RetryResult<T>>> {
  return Promise.all(
    operations.map((op) => retryWithResult(op, options))
  );
}

// ===========================================
// 辅助函数
// ===========================================

/**
 * 计算延迟时间 (带抖动)
 */
function calculateDelay(delay: number, jitter: number, maxDelay: number): number {
  // 添加随机抖动
  const jitterAmount = delay * jitter;
  const randomDelay = delay + (Math.random() * 2 - 1) * jitterAmount;
  return Math.min(Math.max(randomDelay, 0), maxDelay);
}

/**
 * 睡眠函数
 */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * 创建可取消的重试
 */
export function createCancellableRetry<T>(
  operation: () => Promise<T>,
  options: RetryOptions = {}
): { promise: Promise<T>; cancel: () => void } {
  let cancelled = false;
  const { shouldRetry, ...restOptions } = options;

  const wrappedShouldRetry = (error: any) => {
    if (cancelled) return false;
    return shouldRetry ? shouldRetry(error) : true;
  };

  const promise = retry(operation, {
    ...restOptions,
    shouldRetry: wrappedShouldRetry,
  });

  return {
    promise,
    cancel: () => {
      cancelled = true;
    },
  };
}

// ===========================================
// 导出
// ===========================================

export default {
  retry,
  retryWithResult,
  retryAll,
  retryEach,
  createCancellableRetry,
  isTransientError,
  isPermanentError,
  RetryStrategies,
};
