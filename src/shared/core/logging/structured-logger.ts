/**
 * 结构化日志模块
 * 支持 ECS (Elastic Common Schema) 格式、上下文传播、日志采样
 */

import pino from 'pino';
import { AsyncLocalStorage } from 'async_hooks';

// ===========================================
// 类型定义
// ===========================================

export interface LogContext {
  requestId?: string;
  userId?: string;
  correlationId?: string;
  traceId?: string;
  spanId?: string;
  [key: string]: unknown;
}

export interface EcsLogEntry {
  '@timestamp': string;
  log: {
    level: string;
    logger: string;
    origin?: {
      file?: { name?: string };
      function?: string;
    };
  };
  message: string;
  service?: {
    name: string;
    version?: string;
    environment?: string;
  };
  host?: {
    name?: string;
    ip?: string;
  };
  process?: {
    pid: number;
    title?: string;
  };
  event?: {
    duration?: number;
    kind?: string;
    category?: string;
    type?: string;
  };
  error?: {
    message?: string;
    type?: string;
    stack_trace?: string;
    code?: string;
  };
  [key: string]: unknown;
}

export interface StructuredLoggerOptions {
  name?: string;
  level?: string;
  serviceName?: string;
  serviceVersion?: string;
  environment?: string;
  sampling?: {
    initial: number;
    thereafter: number;
  };
  format?: 'pino' | 'ecs' | 'json';
}

// ===========================================
// 异步上下文存储
// ===========================================

const asyncContext = new AsyncLocalStorage<LogContext>();

// ===========================================
// 日志采样器
// ===========================================

class LogSampler {
  private counter = 0;
  private readonly initial: number;
  private readonly thereafter: number;

  constructor(initial: number, thereafter: number) {
    this.initial = initial;
    this.thereafter = thereafter;
  }

  shouldSample(): boolean {
    this.counter++;

    if (this.counter <= this.initial) {
      return true;
    }

    return this.counter % this.thereafter === 0;
  }

  reset(): void {
    this.counter = 0;
  }
}

// ===========================================
// 结构化日志器
// ===========================================

export class StructuredLogger {
  private logger: pino.Logger;
  private serviceName: string;
  private serviceVersion?: string;
  private environment?: string;
  private sampler: LogSampler;
  private format: 'pino' | 'ecs' | 'json';
  private defaultContext: LogContext = {};

  constructor(options: StructuredLoggerOptions = {}) {
    this.serviceName = options.serviceName || 'express-app';
    this.serviceVersion = options.serviceVersion;
    this.environment = options.environment || process.env.NODE_ENV;
    this.format = options.format || 'json';

    const samplerConfig = options.sampling || { initial: 100, thereafter: 10 };
    this.sampler = new LogSampler(samplerConfig.initial, samplerConfig.thereafter);

    // 创建 Pino 日志器
    this.logger = pino({
      name: options.name || this.serviceName,
      level: options.level || process.env.LOG_LEVEL || 'info',
      base: {
        service: {
          name: this.serviceName,
          version: this.serviceVersion,
          environment: this.environment,
        },
        host: {
          name: process.env.HOSTNAME || 'unknown',
        },
      },
      timestamp: () => `,"@timestamp":"${new Date().toISOString()}"`,
      formatters: {
        level: (label) => ({ level: label }),
      },
      serializers: {
        err: pino.stdSerializers.err,
        req: pino.stdSerializers.req,
        res: pino.stdSerializers.res,
      },
    });
  }

  /**
   * 设置默认上下文
   */
  setDefaultContext(context: LogContext): void {
    this.defaultContext = { ...this.defaultContext, ...context };
  }

  /**
   * 获取当前上下文
   */
  getContext(): LogContext {
    return asyncContext.getStore() || this.defaultContext;
  }

  /**
   * 创建带上下文的记录器
   */
  private createEntry(context: LogContext, message: string): EcsLogEntry {
    const baseContext = this.getContext();
    const mergedContext = { ...baseContext, ...context };

    const entry: EcsLogEntry = {
      '@timestamp': new Date().toISOString(),
      log: {
        level: 'info',
        logger: this.serviceName,
      },
      message,
      service: {
        name: this.serviceName,
        version: this.serviceVersion,
        environment: this.environment,
      },
      host: {
        name: process.env.HOSTNAME || 'unknown',
        ip: process.env.HOST_IP || undefined,
      },
      process: {
        pid: process.pid,
        title: process.title,
      },
    };

    // 合并上下文到条目
    return { ...entry, ...mergedContext };
  }

  /**
   * 记录日志
   */
  private log(
    level: 'trace' | 'debug' | 'info' | 'warn' | 'error' | 'fatal',
    message: string,
    context?: Record<string, unknown>
  ): void {
    const entry = this.createEntry(context || {}, message);
    entry.log.level = level;

    switch (level) {
      case 'trace':
        this.logger.trace(entry, message);
        break;
      case 'debug':
        this.logger.debug(entry, message);
        break;
      case 'info':
        this.logger.info(entry, message);
        break;
      case 'warn':
        this.logger.warn(entry, message);
        break;
      case 'error':
        this.logger.error(entry, message);
        break;
      case 'fatal':
        this.logger.fatal(entry, message);
        break;
    }
  }

  /**
   * 跟踪
   */
  trace(message: string, context?: Record<string, unknown>): void {
    if (this.sampler.shouldSample()) {
      this.log('trace', message, context);
    }
  }

  /**
   * 调试
   */
  debug(message: string, context?: Record<string, unknown>): void {
    this.log('debug', message, context);
  }

  /**
   * 信息
   */
  info(message: string, context?: Record<string, unknown>): void {
    this.log('info', message, context);
  }

  /**
   * 警告
   */
  warn(message: string, context?: Record<string, unknown>): void {
    this.log('warn', message, context);
  }

  /**
   * 错误
   */
  error(message: string, context?: Record<string, unknown> | Error): void {
    const ctx = context instanceof Error
      ? { error: { message: context.message, stack: context.stack } }
      : context;
    this.log('error', message, ctx as Record<string, unknown>);
  }

  /**
   * 致命错误
   */
  fatal(message: string, context?: Record<string, unknown> | Error): void {
    const ctx = context instanceof Error
      ? { error: { message: context.message, stack: context.stack } }
      : context;
    this.log('fatal', message, ctx as Record<string, unknown>);
  }

  /**
   * 记录带持续时间的事件
   */
  startTimer(name: string, context?: Record<string, unknown>): () => void {
    const start = process.hrtime.bigint();

    return () => {
      const end = process.hrtime.bigint();
      const durationNs = Number(end - start);
      const durationMs = durationNs / 1e6;

      this.info(`${name} completed`, {
        ...context,
        event: {
          duration: durationMs,
          kind: 'event',
          category: 'process',
          type: 'duration',
        },
      });
    };
  }

  /**
   * 创建子日志器
   */
  child(bindings: Record<string, unknown>): StructuredLogger {
    const child = new StructuredLogger({
      serviceName: this.serviceName,
      serviceVersion: this.serviceVersion,
      environment: this.environment,
    });

    child.defaultContext = { ...this.defaultContext, ...bindings };
    return child;
  }
}

// ===========================================
// 创建默认实例
// ===========================================

export const structuredLogger = new StructuredLogger({
  name: 'express-enterprise',
  serviceName: 'express-enterprise-framework',
  serviceVersion: process.env.npm_package_version || '1.0.0',
  environment: process.env.NODE_ENV,
  sampling: {
    initial: 100,
    thereafter: 10,
  },
});

// ===========================================
// 上下文管理
// ===========================================

export function runWithContext<T>(
  context: LogContext,
  fn: () => T
): T {
  return asyncContext.run(context, fn);
}

export function getContext(): LogContext {
  return asyncContext.getStore() || {};
}

export function setContext(key: string, value: unknown): void {
  const current = asyncContext.getStore() || {};
  asyncContext.run({ ...current, [key]: value }, () => {});
}

// ===========================================
// 请求日志中间件
// ===========================================

import { Request, Response } from 'express';

export function requestLoggingMiddleware(req: Request, res: Response, next: () => void): void {
  const startTime = Date.now();
  const requestId = (req as any).requestId || 'unknown';
  const correlationId = (req.headers['x-correlation-id'] as string) || requestId;

  // 设置上下文
  const context: LogContext = {
    requestId,
    correlationId,
    traceId: (req.headers['x-trace-id'] as string) || requestId,
    userId: (req as any).user?.id,
    method: req.method,
    url: req.url,
    ip: req.ip,
    userAgent: req.get('user-agent'),
  };

  runWithContext(context, () => {
    structuredLogger.info('Request started', {
      method: req.method,
      url: req.url,
      query: req.query,
    });
  });

  // 记录响应
  res.on('finish', () => {
    const duration = Date.now() - startTime;

    runWithContext(context, () => {
      structuredLogger.info('Request completed', {
        method: req.method,
        url: req.url,
        statusCode: res.statusCode,
        duration,
        event: {
          duration,
          kind: 'event',
          category: 'web',
          type: 'access',
        },
      });
    });
  });

  next();
}

export default {
  structuredLogger,
  StructuredLogger,
  runWithContext,
  getContext,
  setContext,
  requestLoggingMiddleware,
};
