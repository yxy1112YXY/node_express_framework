/**
 * 请求超时控制中间件
 * 实现请求级超时、分阶段超时、超时响应处理
 */

import { Request, Response, NextFunction } from 'express';
import { EventEmitter } from 'events';
import { logger } from '../utils/logger.js';

// ===========================================
// 类型定义
// ===========================================

export interface TimeoutOptions {
  timeout: number; // 毫秒
  onTimeout?: (req: Request, res: Response) => void;
  respondOnTimeout?: boolean;
  timeoutStatusCode?: number;
  timeoutMessage?: string;
}

export interface StagedTimeoutOptions {
  readTimeout?: number;      // 读取请求体的超时
  processTimeout?: number;   // 业务处理超时
  writeTimeout?: number;     // 写入响应的超时
  totalTimeout?: number;     // 总超时时间
  onTimeout?: (req: Request, res: Response, stage: string) => void;
}

// ===========================================
// 超时错误
// ===========================================

export class TimeoutError extends Error {
  public readonly statusCode: number;
  public readonly stage: string;
  public readonly startTime: number;

  constructor(message: string, stage: string, startTime: number, statusCode = 503) {
    super(message);
    this.name = 'TimeoutError';
    this.stage = stage;
    this.startTime = startTime;
    this.statusCode = statusCode;
  }
}

// ===========================================
// 请求超时中间件
// ===========================================

export function timeoutMiddleware(options: TimeoutOptions) {
  const {
    timeout,
    onTimeout,
    respondOnTimeout = true,
    timeoutStatusCode = 503,
    timeoutMessage = 'Request timeout',
  } = options;

  return (req: Request, res: Response, next: NextFunction): void => {
    const startTime = Date.now();
    let isFinished = false;

    // 设置超时定时器
    const timer = setTimeout(() => {
      if (!isFinished) {
        isFinished = true;

        const elapsed = Date.now() - startTime;

        logger.warn({
          requestId: req.requestId,
          method: req.method,
          url: req.url,
          elapsed,
          timeout,
        }, 'Request timeout');

        // 调用超时回调
        onTimeout?.(req, res);

        // 发送超时响应
        if (respondOnTimeout && !res.headersSent) {
          res.status(timeoutStatusCode).json({
            success: false,
            error: {
              code: 'REQUEST_TIMEOUT',
              message: timeoutMessage,
              requestId: req.requestId,
              timeout: elapsed,
            },
          });
        }

        // 中止请求
        if (!res.writableEnded) {
          res.end();
        }
      }
    }, timeout);

    // 确保响应完成后清除定时器
    res.on('finish', () => {
      isFinished = true;
      clearTimeout(timer);
    });

    res.on('close', () => {
      isFinished = true;
      clearTimeout(timer);
    });

    // 将超时方法附加到请求
    (req as any).setTimeout = (ms: number, callback?: () => void) => {
      clearTimeout(timer);
      setTimeout(() => {
        if (!isFinished) {
          callback?.();
        }
      }, ms);
    };

    next();
  };
}

// ===========================================
// 分阶段超时中间件
// ===========================================

export function stagedTimeoutMiddleware(options: StagedTimeoutOptions) {
  const {
    readTimeout = 5000,
    processTimeout = 30000,
    writeTimeout = 10000,
    totalTimeout = 60000,
    onTimeout,
  } = options;

  const timeouts = new EventEmitter();

  return (req: Request, res: Response, next: NextFunction): void => {
    const startTime = Date.now();
    let currentStage = 'idle';
    let stageTimer: NodeJS.Timeout | null = null;
    let totalTimer: NodeJS.Timeout | null = null;

    // 清除当前阶段定时器
    const clearStageTimer = () => {
      if (stageTimer) {
        clearTimeout(stageTimer);
        stageTimer = null;
      }
    };

    // 设置阶段超时
    const setStageTimeout = (stage: string, ms: number) => {
      clearStageTimer();
      currentStage = stage;

      stageTimer = setTimeout(() => {
        if (!res.writableEnded) {
          logger.warn({
            requestId: req.requestId,
            method: req.method,
            url: req.url,
            stage,
            elapsed: Date.now() - startTime,
          }, 'Stage timeout');

          onTimeout?.(req, res, stage);
          timeouts.emit('timeout', stage);

          res.status(503).json({
            success: false,
            error: {
              code: 'TIMEOUT',
              message: `${stage} timeout`,
              requestId: req.requestId,
              stage,
              elapsed: Date.now() - startTime,
            },
          });

          res.end();
        }
      }, ms);
    };

    // 监听请求事件
    req.once('readable', () => {
      setStageTimeout('read', readTimeout);
    });

    req.once('end', () => {
      setStageTimeout('process', processTimeout);
    });

    res.on('finish', () => {
      clearStageTimer();
      if (totalTimer) clearTimeout(totalTimer);
    });

    // 设置总超时
    totalTimer = setTimeout(() => {
      if (!res.writableEnded) {
        logger.error({
          requestId: req.requestId,
          method: req.method,
          url: req.url,
          elapsed: Date.now() - startTime,
        }, 'Total request timeout');

        onTimeout?.(req, res, 'total');

        res.status(503).json({
          success: false,
          error: {
            code: 'REQUEST_TIMEOUT',
            message: 'Request processing timeout',
            requestId: req.requestId,
            elapsed: Date.now() - startTime,
          },
        });

        res.end();
      }
    }, totalTimeout);

    // 将超时管理方法附加到请求
    (req as any).extendTimeout = (stage: string, ms: number) => {
      setStageTimeout(stage, ms);
    };

    (req as any).clearTimeout = () => {
      clearStageTimer();
      if (totalTimer) {
        clearTimeout(totalTimer);
        totalTimer = null;
      }
    };

    next();
  };
}

// ===========================================
// 异步超时包装器
// ===========================================

export async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  errorMessage = 'Operation timeout'
): Promise<T> {
  let timeoutId: NodeJS.Timeout;

  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(new TimeoutError(errorMessage, 'async', Date.now()));
    }, timeoutMs);
  });

  try {
    const result = await Promise.race([promise, timeoutPromise]);
    clearTimeout(timeoutId!);
    return result;
  } catch (error) {
    clearTimeout(timeoutId!);
    throw error;
  }
}

// ===========================================
// 超时配置
// ===========================================

export const DEFAULT_TIMEOUTS = {
  // 读取请求体
  read: 5000,

  // 简单查询
  query: 10000,

  // 复杂查询
  complexQuery: 30000,

  // 文件操作
  fileUpload: 60000,

  // 文件下载
  fileDownload: 120000,

  // 外部 API 调用
  externalApi: 30000,

  // 写入响应
  write: 10000,

  // 默认总超时
  total: 60000,
} as const;

export function createTimeoutMiddleware(type: keyof typeof DEFAULT_TIMEOUTS, custom?: Partial<TimeoutOptions>) {
  const timeout = DEFAULT_TIMEOUTS[type];

  return timeoutMiddleware({
    timeout,
    ...custom,
  });
}

export default {
  timeoutMiddleware,
  stagedTimeoutMiddleware,
  withTimeout,
  TimeoutError,
  DEFAULT_TIMEOUTS,
  createTimeoutMiddleware,
};
