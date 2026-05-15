/**
 * 监控与指标收集模块
 * 支持 Prometheus 格式指标、请求追踪、性能监控
 */

import { Request, Response, NextFunction } from 'express';
import { config } from '../config/env.js';
import { logger } from '../utils/logger.js';
import client from 'prom-client';

// ===========================================
// 类型定义
// ===========================================

export interface MetricsConfig {
  enabled: boolean;
  port: number;
  path: string;
}

export interface RequestMetrics {
  method: string;
  route: string;
  statusCode: number;
  duration: number;
  userAgent?: string;
  ip?: string;
}

// ===========================================
# Prometheus 客户端初始化
// ===========================================

// 默认注册表
const register = new client.Registry();

// 添加默认指标
client.collectDefaultMetrics({ register });

// ===========================================
// 自定义指标
// ===========================================

/**
 * HTTP 请求计数
 */
export const httpRequestsTotal = new client.Counter({
  name: 'http_requests_total',
  help: 'Total number of HTTP requests',
  labelNames: ['method', 'route', 'status_code'],
  registers: [register],
});

/**
 * HTTP 请求持续时间
 */
export const httpRequestDuration = new client.Histogram({
  name: 'http_request_duration_seconds',
  help: 'HTTP request duration in seconds',
  labelNames: ['method', 'route', 'status_code'],
  buckets: [0.001, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
  registers: [register],
});

/**
 * 活跃请求数
 */
export const httpActiveRequests = new client.Gauge({
  name: 'http_active_requests',
  help: 'Number of active HTTP requests',
  registers: [register],
});

/**
 * 数据库查询计数
 */
export const dbQueryTotal = new client.Counter({
  name: 'db_queries_total',
  help: 'Total number of database queries',
  labelNames: ['operation', 'model'],
  registers: [register],
});

/**
 * 数据库查询持续时间
 */
export const dbQueryDuration = new client.Histogram({
  name: 'db_query_duration_seconds',
  help: 'Database query duration in seconds',
  labelNames: ['operation', 'model'],
  buckets: [0.001, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5],
  registers: [register],
});

/**
 * 缓存命中计数
 */
export const cacheHitsTotal = new client.Counter({
  name: 'cache_hits_total',
  help: 'Total number of cache hits',
  labelNames: ['cache', 'result'],
  registers: [register],
});

/**
 * 缓存操作持续时间
 */
export const cacheOperationDuration = new client.Histogram({
  name: 'cache_operation_duration_seconds',
  help: 'Cache operation duration in seconds',
  labelNames: ['operation'],
  buckets: [0.0001, 0.0005, 0.001, 0.005, 0.01, 0.025, 0.05, 0.1],
  registers: [register],
});

/**
 * 认证事件计数
 */
export const authEventsTotal = new client.Counter({
  name: 'auth_events_total',
  help: 'Total number of authentication events',
  labelNames: ['event', 'status'],
  registers: [register],
});

/**
 * 错误计数
 */
export const errorsTotal = new client.Counter({
  name: 'errors_total',
  help: 'Total number of errors',
  labelNames: ['type', 'code'],
  registers: [register],
});

/**
 * 任务队列指标
 */
export const queueJobsTotal = new client.Counter({
  name: 'queue_jobs_total',
  help: 'Total number of queue jobs',
  labelNames: ['queue', 'job_name', 'status'],
  registers: [register],
});

export const queueJobDuration = new client.Histogram({
  name: 'queue_job_duration_seconds',
  help: 'Queue job duration in seconds',
  labelNames: ['queue', 'job_name'],
  buckets: [0.1, 0.5, 1, 2.5, 5, 10, 30, 60, 120],
  registers: [register],
});

export const queuePendingJobs = new client.Gauge({
  name: 'queue_pending_jobs',
  help: 'Number of pending jobs in queue',
  labelNames: ['queue'],
  registers: [register],
});

// ===========================================
// 请求追踪
// ===========================================

interface TraceSpan {
  id: string;
  name: string;
  startTime: number;
  endTime?: number;
  tags: Record<string, string | number>;
  children: TraceSpan[];
}

class Tracer {
  private spans = new Map<string, TraceSpan>();
  private requestTraces = new Map<string, TraceSpan[]>();

  /**
   * 开始追踪
   */
  startTrace(traceId: string): void {
    this.requestTraces.set(traceId, []);
  }

  /**
   * 开始一个 span
   */
  startSpan(traceId: string, spanId: string, name: string): TraceSpan {
    const span: TraceSpan = {
      id: spanId,
      name,
      startTime: Date.now(),
      tags: {},
      children: [],
    };

    const spans = this.requestTraces.get(traceId) || [];
    spans.push(span);
    this.requestTraces.set(traceId, spans);
    this.spans.set(spanId, span);

    return span;
  }

  /**
   * 结束一个 span
   */
  endSpan(spanId: string, tags?: Record<string, string | number>): void {
    const span = this.spans.get(spanId);
    if (span) {
      span.endTime = Date.now();
      if (tags) {
        span.tags = { ...span.tags, ...tags };
      }
    }
  }

  /**
   * 获取追踪结果
   */
  getTrace(traceId: string): TraceSpan[] {
    return this.requestTraces.get(traceId) || [];
  }

  /**
   * 清理追踪数据
   */
  clearTrace(traceId: string): void {
    const spans = this.requestTraces.get(traceId) || [];
    for (const span of spans) {
      this.spans.delete(span.id);
    }
    this.requestTraces.delete(traceId);
  }
}

export const tracer = new Tracer();

// ===========================================
// 中间件
// ===========================================

/**
 * 指标收集中间件
 */
export function metricsMiddleware(req: Request, res: Response, next: NextFunction): void {
  if (!config.metrics.enabled) {
    return next();
  }

  const startTime = Date.now();
  const traceId = req.headers['x-trace-id'] as string || generateTraceId();
  
  // 开始追踪
  tracer.startTrace(traceId);
  
  // 增加活跃请求数
  httpActiveRequests.inc();

  // 记录开始时间
  res.on('finish', () => {
    const duration = (Date.now() - startTime) / 1000;
    const route = req.route?.path || req.path;
    const labels = {
      method: req.method,
      route: route || 'unknown',
      status_code: res.statusCode.toString(),
    };

    // 记录指标
    httpRequestsTotal.inc(labels);
    httpRequestDuration.observe(labels, duration);
    
    // 减少活跃请求数
    httpActiveRequests.dec();

    // 记录请求日志
    logger.info({
      type: 'http_request',
      method: req.method,
      path: req.path,
      statusCode: res.statusCode,
      duration: `${duration.toFixed(3)}s`,
      ip: req.ip,
      userAgent: req.headers['user-agent'],
      traceId,
    });

    // 清理追踪数据
    tracer.clearTrace(traceId);
  });

  next();
}

/**
 * 生成追踪 ID
 */
function generateTraceId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 15)}`;
}

// ===========================================
# 指标端点
// ===========================================

/**
 * 获取 Prometheus 格式指标
 */
export async function getMetrics(): Promise<string> {
  return register.metrics();
}

/**
 * 获取指标注册表
 */
export function getRegister(): client.Registry {
  return register;
}

// ===========================================
// 数据库查询包装器
// ===========================================

export function instrumentDbQuery<T>(
  operation: string,
  model: string,
  fn: () => Promise<T>
): Promise<T> {
  const startTime = Date.now();

  return fn().then((result) => {
    const duration = (Date.now() - startTime) / 1000;
    dbQueryDuration.observe({ operation, model }, duration);
    dbQueryTotal.inc({ operation, model });
    return result;
  }).catch((error) => {
    errorsTotal.inc({ type: 'database', code: (error as any).code || 'UNKNOWN' });
    throw error;
  });
}

// ===========================================
// 缓存包装器
// ===========================================

export async function instrumentCacheOperation<T>(
  operation: 'get' | 'set' | 'del' | 'hit' | 'miss',
  cacheName: string,
  fn: () => Promise<T>
): Promise<T> {
  const startTime = Date.now();

  return fn().then((result) => {
    const duration = (Date.now() - startTime) / 1000;
    cacheOperationDuration.observe({ operation }, duration);

    if (operation === 'get') {
      const hit = result !== null;
      cacheHitsTotal.inc({ cache: cacheName, result: hit ? 'hit' : 'miss' });
    }

    return result;
  });
}

// ===========================================
// 健康检查扩展
// ===========================================

export async function getDetailedMetrics(): Promise<Record<string, unknown>> {
  const metrics = await register.getMetricsAsJSON();

  return {
    uptime: process.uptime(),
    memory: process.memoryUsage(),
    cpu: process.cpuUsage(),
    eventLoopLag: await measureEventLoopLag(),
    activeRequests: await httpActiveRequests.get(),
    timestamp: new Date().toISOString(),
    metrics,
  };
}

/**
 * 测量事件循环延迟
 */
function measureEventLoopLag(): Promise<number> {
  return new Promise((resolve) => {
    const start = Date.now();
    setImmediate(() => {
      resolve(Date.now() - start);
    });
  });
}

// ===========================================
// 导出
// ===========================================

export default {
  register,
  metrics: {
    httpRequestsTotal,
    httpRequestDuration,
    httpActiveRequests,
    dbQueryTotal,
    dbQueryDuration,
    cacheHitsTotal,
    cacheOperationDuration,
    authEventsTotal,
    errorsTotal,
    queueJobsTotal,
    queueJobDuration,
    queuePendingJobs,
  },
  tracer,
  metricsMiddleware,
  getMetrics,
  getRegister,
  instrumentDbQuery,
  instrumentCacheOperation,
  getDetailedMetrics,
};
