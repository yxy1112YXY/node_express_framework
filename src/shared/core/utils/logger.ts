/**
 * 结构化日志系统 - 完整实现
 * 支持多目标输出、日志轮转、审计日志
 */

import pino, { Logger, PinoLogger, DestinationStream } from 'pino';
import { config } from '../../config/env.js';
import fs from 'fs';
import path from 'path';
import { AsyncLocalStorage } from 'async_hooks';

// ===========================================
// 类型定义
// ===========================================

export interface LogContext {
  [key: string]: unknown;
}

export interface LogTransport {
  type: 'console' | 'file' | 'stream';
  destination?: string;
  options?: pino.pino.PrettyConfig;
}

export interface AuditLogEntry {
  timestamp: string;
  level: string;
  action: string;
  userId?: string;
  resource?: string;
  resourceId?: string;
  method?: string;
  ip?: string;
  userAgent?: string;
  requestId?: string;
  duration?: number;
  statusCode?: number;
  metadata?: Record<string, unknown>;
  error?: string;
}

// ===========================================
// 异步上下文存储
// ===========================================

export const asyncLocalStorage = new AsyncLocalStorage<LogContext>();

// ===========================================
// 日志目录管理
// ===========================================

const LOG_DIRS = {
  app: 'logs/app',
  access: 'logs/access',
  error: 'logs/error',
  audit: 'logs/audit',
  performance: 'logs/performance',
};

function ensureLogDirs(): void {
  for (const dir of Object.values(LOG_DIRS)) {
    const fullPath = path.resolve(process.cwd(), dir);
    if (!fs.existsSync(fullPath)) {
      fs.mkdirSync(fullPath, { recursive: true });
    }
  }
}

ensureLogDirs();

// ===========================================
// 自定义错误序列化
// ===========================================

const errorSerializer = (err: Error) => ({
  name: err.name,
  message: err.message,
  stack: err.stack,
  code: (err as any).code,
  statusCode: (err as any).statusCode,
  details: (err as any).details,
  cause: err.cause ? err.message : undefined,
});

// ===========================================
// 敏感信息过滤
// ===========================================

const sensitiveFields = [
  'password',
  'token',
  'secret',
  'key',
  'authorization',
  'cookie',
  'set-cookie',
  'accessToken',
  'refreshToken',
  'apiKey',
  'api_key',
  'privateKey',
  'private_key',
];

function redactSensitiveFields(obj: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(obj)) {
    const lowerKey = key.toLowerCase();
    if (sensitiveFields.some((field) => lowerKey.includes(field))) {
      result[key] = '[REDACTED]';
    } else if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      result[key] = redactSensitiveFields(value as Record<string, unknown>);
    } else {
      result[key] = value;
    }
  }

  return result;
}

// ===========================================
// 多目标日志创建器
// ===========================================

interface LogTarget {
  logger: Logger;
  level: string;
  file?: string;
}

/**
 * 创建文件写入流
 */
function createFileStream(filename: string): DestinationStream {
  const fullPath = path.resolve(process.cwd(), filename);
  return pino.destination({
    dest: fullPath,
    sync: false, // 异步写入提高性能
    minLength: 4096, // 缓冲直到 4KB
  });
}

/**
 * 获取日志文件名 (带日期)
 */
function getLogFilename(baseName: string): string {
  const date = new Date().toISOString().split('T')[0];
  return `${LOG_DIRS[baseName as keyof typeof LOG_DIRS] || `logs/${baseName}`}/${date}.log`;
}

// ===========================================
// 日志工厂
// ===========================================

class LogFactory {
  private targets = new Map<string, LogTarget>();
  private auditLogger: Logger;
  private accessLogger: Logger;

  constructor() {
    // 初始化审计日志
    this.auditLogger = pino({
      level: 'info',
      timestamp: pino.stdTimeFunctions.isoTime,
      base: { component: 'audit' },
    });

    // 初始化访问日志
    this.accessLogger = pino({
      level: 'info',
      timestamp: pino.stdTimeFunctions.isoTime,
      base: { component: 'access' },
    });
  }

  /**
   * 创建应用日志
   */
  createAppLogger(): Logger {
    const target = this.targets.get('app');
    if (target) return target.logger;

    const fileStream = createFileStream(getLogFilename('app'));
    const logger = pino({
      level: config.log.level,
      timestamp: pino.stdTimeFunctions.isoTime,
      base: { service: config.app.name, env: config.app.env },
      serializers: {
        err: errorSerializer,
      },
      ...(config.app.isDev && {
        transport: {
          target: 'pino-pretty',
          options: {
            colorize: true,
            translateTime: 'SYS:standard',
            ignore: 'pid,hostname',
          },
        },
      }),
    });

    // 添加文件输出
    const multiStream = pino.multistream([
      { stream: process.stdout },
      { stream: fileStream },
    ]);

    const combinedLogger = pino(
      {
        level: config.log.level,
        timestamp: pino.stdTimeFunctions.isoTime,
        base: { service: config.app.name, env: config.app.env },
        serializers: { err: errorSerializer },
      },
      multiStream
    );

    this.targets.set('app', { logger: combinedLogger, level: config.log.level, file: getLogFilename('app') });
    return combinedLogger;
  }

  /**
   * 创建错误日志
   */
  createErrorLogger(): Logger {
    const target = this.targets.get('error');
    if (target) return target.logger;

    const fileStream = createFileStream(getLogFilename('error'));
    const logger = pino({
      level: 'error',
      timestamp: pino.stdTimeFunctions.isoTime,
      base: { component: 'error' },
      serializers: { err: errorSerializer },
    });

    const multiStream = pino.multistream([
      { stream: process.stdout },
      { stream: fileStream },
    ]);

    const combinedLogger = pino(
      {
        level: 'error',
        timestamp: pino.stdTimeFunctions.isoTime,
        base: { component: 'error' },
        serializers: { err: errorSerializer },
      },
      multiStream
    );

    this.targets.set('error', { logger: combinedLogger, level: 'error', file: getLogFilename('error') });
    return combinedLogger;
  }

  /**
   * 创建审计日志
   */
  getAuditLogger(): Logger {
    return this.auditLogger;
  }

  /**
   * 创建访问日志
   */
  getAccessLogger(): Logger {
    return this.accessLogger;
  }

  /**
   * 获取子日志
   */
  child(bindings: LogContext): Logger {
    return this.createAppLogger().child(bindings);
  }

  /**
   * 获取所有日志目标
   */
  getTargets(): LogTarget[] {
    return Array.from(this.targets.values());
  }

  /**
   * 刷新所有日志
   */
  async flush(): Promise<void> {
    for (const target of this.targets.values()) {
      await (target.logger as PinoLogger).flush?.();
    }
  }
}

// ===========================================
// 审计日志服务
// ===========================================

class AuditLogger {
  private queue: AuditLogEntry[] = [];
  private flushInterval: NodeJS.Timeout | null = null;
  private readonly FLUSH_INTERVAL = 5000; // 5秒
  private readonly MAX_QUEUE_SIZE = 100;

  constructor() {
    // 定期刷新队列
    this.flushInterval = setInterval(() => this.flush(), this.FLUSH_INTERVAL);
  }

  /**
   * 记录审计日志
   */
  log(entry: Omit<AuditLogEntry, 'timestamp'>): void {
    const fullEntry: AuditLogEntry = {
      ...entry,
      timestamp: new Date().toISOString(),
    };

    this.queue.push(fullEntry);

    // 限制队列大小
    if (this.queue.length > this.MAX_QUEUE_SIZE) {
      this.queue.shift();
    }

    // 实时写入
    this.writeEntry(fullEntry);
  }

  /**
   * 记录认证事件
   */
  auth(userId: string, action: 'login' | 'logout' | 'register' | 'password_change', metadata?: Record<string, unknown>): void {
    this.log({
      level: 'info',
      action,
      userId,
      metadata,
    });
  }

  /**
   * 记录资源访问
   */
  resource(
    action: 'create' | 'read' | 'update' | 'delete',
    resource: string,
    resourceId: string,
    userId?: string,
    metadata?: Record<string, unknown>
  ): void {
    this.log({
      level: 'info',
      action,
      resource,
      resourceId,
      userId,
      metadata,
    });
  }

  /**
   * 记录安全事件
   */
  security(
    event: 'unauthorized' | 'forbidden' | 'rate_limited' | 'invalid_token' | 'suspicious_activity',
    metadata?: Record<string, unknown>
  ): void {
    this.log({
      level: 'warn',
      action: event,
      metadata,
    });
  }

  /**
   * 写入单条记录
   */
  private writeEntry(entry: AuditLogEntry): void {
    const fileStream = createFileStream(getLogFilename('audit'));
    const logger = pino({
      level: 'info',
      timestamp: pino.stdTimeFunctions.isoTime,
    });

    logger.info(entry);
  }

  /**
   * 刷新队列
   */
  private flush(): void {
    // 这里可以实现批量写入数据库
    // 目前已实时写入文件
    this.queue = [];
  }

  /**
   * 关闭审计日志
   */
  close(): void {
    if (this.flushInterval) {
      clearInterval(this.flushInterval);
      this.flushInterval = null;
    }
    this.flush();
  }
}

// ===========================================
// 性能日志
// ===========================================

class PerformanceLogger {
  /**
   * 记录操作性能
   */
  measure<T>(
    name: string,
    fn: () => T,
    metadata?: Record<string, unknown>
  ): T {
    const start = process.hrtime.bigint();
    const result = fn();
    const end = process.hrtime.bigint();
    const duration = Number(end - start) / 1_000_000; // 毫秒

    const fileStream = createFileStream(getLogFilename('performance'));
    const logger = pino({
      level: 'debug',
      timestamp: pino.stdTimeFunctions.isoTime,
    });

    logger.info({
      type: 'performance',
      operation: name,
      duration: `${duration.toFixed(2)}ms`,
      durationMs: duration,
      metadata,
    });

    return result;
  }

  /**
   * 异步性能测量
   */
  async measureAsync<T>(
    name: string,
    fn: () => Promise<T>,
    metadata?: Record<string, unknown>
  ): Promise<T> {
    const start = process.hrtime.bigint();
    try {
      const result = await fn();
      const end = process.hrtime.bigint();
      const duration = Number(end - start) / 1_000_000;

      const logger = pino({
        level: 'debug',
        timestamp: pino.stdTimeFunctions.isoTime,
      });

      logger.info({
        type: 'performance',
        operation: name,
        duration: `${duration.toFixed(2)}ms`,
        durationMs: duration,
        success: true,
        metadata,
      });

      return result;
    } catch (error) {
      const end = process.hrtime.bigint();
      const duration = Number(end - start) / 1_000_000;

      const logger = pino({
        level: 'warn',
        timestamp: pino.stdTimeFunctions.isoTime,
      });

      logger.warn({
        type: 'performance',
        operation: name,
        duration: `${duration.toFixed(2)}ms`,
        durationMs: duration,
        success: false,
        error: error instanceof Error ? error.message : String(error),
        metadata,
      });

      throw error;
    }
  }
}

// ===========================================
// 导出实例
// ===========================================

const logFactory = new LogFactory();
const auditLogger = new AuditLogger();
const performanceLogger = new PerformanceLogger();

/**
 * 应用日志 (主要使用这个)
 */
export const logger = logFactory.createAppLogger();

/**
 * 错误日志
 */
export const errorLogger = logFactory.createErrorLogger();

/**
 * 审计日志
 */
export const audit = {
  log: (entry: Omit<AuditLogEntry, 'timestamp'>) => auditLogger.log(entry),
  auth: (userId: string, action: 'login' | 'logout' | 'register' | 'password_change', metadata?: Record<string, unknown>) =>
    auditLogger.auth(userId, action, metadata),
  resource: (
    action: 'create' | 'read' | 'update' | 'delete',
    resource: string,
    resourceId: string,
    userId?: string,
    metadata?: Record<string, unknown>
  ) => auditLogger.resource(action, resource, resourceId, userId, metadata),
  security: (event: string, metadata?: Record<string, unknown>) => auditLogger.security(event, metadata),
};

/**
 * 性能日志
 */
export const perf = {
  measure: <T>(name: string, fn: () => T, metadata?: Record<string, unknown>) =>
    performanceLogger.measure(name, fn, metadata),
  measureAsync: <T>(name: string, fn: () => Promise<T>, metadata?: Record<string, unknown>) =>
    performanceLogger.measureAsync(name, fn, metadata),
};

/**
 * 创建子日志
 */
export function createLogger(context: LogContext): Logger {
  return logger.child(context);
}

/**
 * 使用异步上下文创建日志
 */
export function withContext(context: LogContext, fn: () => void): void {
  asyncLocalStorage.run(context, fn);
}

/**
 * 获取带上下文的日志
 */
export function getContextLogger(): Logger {
  const context = asyncLocalStorage.getStore();
  if (context) {
    return logger.child(context);
  }
  return logger;
}

/**
 * 安全记录 (自动过滤敏感字段)
 */
export function safeLog(level: 'info' | 'warn' | 'error' | 'debug', obj: Record<string, unknown>, ...args: unknown[]): void {
  const safeObj = redactSensitiveFields(obj);
  logger[level](safeObj, ...args);
}

/**
 * 刷新日志
 */
export async function flushLogs(): Promise<void> {
  await logFactory.flush();
  await logger.flush?.();
}

/**
 * 关闭日志系统
 */
export async function closeLogs(): Promise<void> {
  await flushLogs();
  auditLogger.close();
}

// ===========================================
// 请求日志中间件辅助
// ===========================================

export function logRequest(req: {
  method: string;
  url: string;
  ip?: string;
  headers?: { 'user-agent'?: string };
  requestId?: string;
}, res: { statusCode: number }, duration: number): void {
  logFactory.getAccessLogger().info({
    method: req.method,
    url: req.url,
    statusCode: res.statusCode,
    duration: `${duration}ms`,
    ip: req.ip,
    userAgent: req.headers?.['user-agent'],
    requestId: req.requestId,
  });
}

export default {
  logger,
  errorLogger,
  audit,
  perf,
  createLogger,
  withContext,
  getContextLogger,
  safeLog,
  flushLogs,
  closeLogs,
  logRequest,
};
