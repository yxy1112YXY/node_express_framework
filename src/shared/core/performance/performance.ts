/**
 * 性能指标模块
 * 实现 TTFB、FCP、CLS 指标、慢查询检测和告警
 */

import { Request, Response, NextFunction } from 'express';
import { EventEmitter } from 'events';
import { logger } from '../utils/logger.js';

// ===========================================
// 类型定义
// ===========================================

export interface PerformanceMetrics {
  ttfb: number;          // Time To First Byte (ms)
  ttcp?: number;         // Time To Close Processing (ms)
  contentDownload?: number; // Content Download Time (ms)
  totalTime: number;      // Total Request Time (ms)
}

export interface SlowRequestThreshold {
  warning: number;  // ms
  critical: number; // ms
}

export interface PerformanceThresholds {
  ttfb: SlowRequestThreshold;
  total: SlowRequestThreshold;
  dbQuery: SlowRequestThreshold;
  externalApi: SlowRequestThreshold;
}

export interface PerformanceAlert {
  type: 'slow_request' | 'slow_query' | 'memory_high' | 'event_loop_lag';
  severity: 'warning' | 'critical';
  message: string;
  value: number;
  threshold: number;
  requestId?: string;
  timestamp: number;
}

// ===========================================
// 默认阈值
// ===========================================

const DEFAULT_THRESHOLDS: PerformanceThresholds = {
  ttfb: { warning: 100, critical: 500 },
  total: { warning: 1000, critical: 5000 },
  dbQuery: { warning: 100, critical: 500 },
  externalApi: { warning: 500, critical: 2000 },
};

// ===========================================
// 性能监控器
// ===========================================

class PerformanceMonitor extends EventEmitter {
  private thresholds: PerformanceThresholds;
  private slowRequests: Map<string, PerformanceMetrics> = new Map();
  private slowQueries: Map<string, { duration: number; query: string; timestamp: number }> = new Map();
  private alerts: PerformanceAlert[] = [];
  private readonly maxAlerts = 100;
  private readonly maxSlowRequests = 100;

  constructor(thresholds?: Partial<PerformanceThresholds>) {
    super();
    this.thresholds = { ...DEFAULT_THRESHOLDS, ...thresholds };
  }

  /**
   * 记录请求性能
   */
  recordRequest(req: Request, res: Response, metrics: PerformanceMetrics): void {
    const requestId = req.requestId || 'unknown';

    // 检查 TTFB
    if (metrics.ttfb >= this.thresholds.ttfb.critical) {
      this.emitAlert({
        type: 'slow_request',
        severity: 'critical',
        message: `Critical: TTFB exceeded ${this.thresholds.ttfb.critical}ms`,
        value: metrics.ttfb,
        threshold: this.thresholds.ttfb.critical,
        requestId,
      });
    } else if (metrics.ttfb >= this.thresholds.ttfb.warning) {
      this.emitAlert({
        type: 'slow_request',
        severity: 'warning',
        message: `Warning: TTFB exceeded ${this.thresholds.ttfb.warning}ms`,
        value: metrics.ttfb,
        threshold: this.thresholds.ttfb.warning,
        requestId,
      });
    }

    // 检查总时间
    if (metrics.totalTime >= this.thresholds.total.critical) {
      this.emitAlert({
        type: 'slow_request',
        severity: 'critical',
        message: `Critical: Total request time exceeded ${this.thresholds.total.critical}ms`,
        value: metrics.totalTime,
        threshold: this.thresholds.total.critical,
        requestId,
      });
    } else if (metrics.totalTime >= this.thresholds.total.warning) {
      this.emitAlert({
        type: 'slow_request',
        severity: 'warning',
        message: `Warning: Total request time exceeded ${this.thresholds.total.warning}ms`,
        value: metrics.totalTime,
        threshold: this.thresholds.total.warning,
        requestId,
      });
    }

    // 记录慢请求
    if (metrics.totalTime >= this.thresholds.total.warning) {
      this.recordSlowRequest(requestId, metrics);
    }

    // 记录日志
    logger.info({
      requestId,
      method: req.method,
      url: req.url,
      statusCode: res.statusCode,
      ttfb: metrics.ttfb,
      totalTime: metrics.totalTime,
    }, 'Request performance recorded');
  }

  /**
   * 记录慢请求
   */
  private recordSlowRequest(requestId: string, metrics: PerformanceMetrics): void {
    this.slowRequests.set(requestId, metrics);

    if (this.slowRequests.size > this.maxSlowRequests) {
      const firstKey = this.slowRequests.keys().next().value;
      if (firstKey) {
        this.slowRequests.delete(firstKey);
      }
    }
  }

  /**
   * 记录数据库查询
   */
  recordDbQuery(query: string, duration: number, requestId?: string): void {
    if (duration >= this.thresholds.dbQuery.critical) {
      this.emitAlert({
        type: 'slow_query',
        severity: 'critical',
        message: `Critical: DB query exceeded ${this.thresholds.dbQuery.critical}ms`,
        value: duration,
        threshold: this.thresholds.dbQuery.critical,
        requestId,
      });
    } else if (duration >= this.thresholds.dbQuery.warning) {
      this.emitAlert({
        type: 'slow_query',
        severity: 'warning',
        message: `Warning: DB query exceeded ${this.thresholds.dbQuery.warning}ms`,
        value: duration,
        threshold: this.thresholds.dbQuery.warning,
        requestId,
      });
    }

    // 记录慢查询
    if (duration >= this.thresholds.dbQuery.warning) {
      this.slowQueries.set(`${Date.now()}-${Math.random()}`, {
        duration,
        query: query.substring(0, 200),
        timestamp: Date.now(),
      });

      if (this.slowQueries.size > 50) {
        const firstKey = this.slowQueries.keys().next().value;
        if (firstKey) {
          this.slowQueries.delete(firstKey);
        }
      }
    }
  }

  /**
   * 检查内存使用
   */
  checkMemoryUsage(): void {
    const memUsage = process.memoryUsage();
    const heapUsedPercent = (memUsage.heapUsed / memUsage.heapTotal) * 100;

    if (heapUsedPercent > 90) {
      this.emitAlert({
        type: 'memory_high',
        severity: 'critical',
        message: `Critical: Memory usage at ${heapUsedPercent.toFixed(1)}%`,
        value: heapUsedPercent,
        threshold: 90,
      });
    } else if (heapUsedPercent > 80) {
      this.emitAlert({
        type: 'memory_high',
        severity: 'warning',
        message: `Warning: Memory usage at ${heapUsedPercent.toFixed(1)}%`,
        value: heapUsedPercent,
        threshold: 80,
      });
    }
  }

  /**
   * 检查事件循环延迟
   */
  checkEventLoopLag(lag: number): void {
    if (lag > 500) {
      this.emitAlert({
        type: 'event_loop_lag',
        severity: 'critical',
        message: `Critical: Event loop lag at ${lag}ms`,
        value: lag,
        threshold: 500,
      });
    } else if (lag > 100) {
      this.emitAlert({
        type: 'event_loop_lag',
        severity: 'warning',
        message: `Warning: Event loop lag at ${lag}ms`,
        value: lag,
        threshold: 100,
      });
    }
  }

  /**
   * 发出告警
   */
  private emitAlert(alert: Omit<PerformanceAlert, 'timestamp'>): void {
    const fullAlert: PerformanceAlert = {
      ...alert,
      timestamp: Date.now(),
    };

    this.alerts.push(fullAlert);

    if (this.alerts.length > this.maxAlerts) {
      this.alerts.shift();
    }

    // 触发事件
    this.emit('alert', fullAlert);

    // 记录日志
    if (alert.severity === 'critical') {
      logger.error(fullAlert, 'Performance alert: ' + alert.message);
    } else {
      logger.warn(fullAlert, 'Performance warning: ' + alert.message);
    }
  }

  /**
   * 获取慢请求列表
   */
  getSlowRequests(): { requestId: string; metrics: PerformanceMetrics }[] {
    return Array.from(this.slowRequests.entries()).map(([requestId, metrics]) => ({
      requestId,
      metrics,
    }));
  }

  /**
   * 获取慢查询列表
   */
  getSlowQueries(): { duration: number; query: string; timestamp: number }[] {
    return Array.from(this.slowQueries.values()).sort((a, b) => b.duration - a.duration);
  }

  /**
   * 获取告警列表
   */
  getAlerts(severity?: 'warning' | 'critical'): PerformanceAlert[] {
    if (severity) {
      return this.alerts.filter((a) => a.severity === severity);
    }
    return [...this.alerts];
  }

  /**
   * 清除告警
   */
  clearAlerts(): void {
    this.alerts = [];
  }

  /**
   * 获取性能摘要
   */
  getSummary(): {
    slowRequestsCount: number;
    slowQueriesCount: number;
    alertsCount: number;
    criticalAlertsCount: number;
    averageTtfB?: number;
    averageTotalTime?: number;
  } {
    const slowRequests = this.getSlowRequests();
    const alerts = this.getAlerts();

    return {
      slowRequestsCount: slowRequests.length,
      slowQueriesCount: this.slowQueries.size,
      alertsCount: alerts.length,
      criticalAlertsCount: alerts.filter((a) => a.severity === 'critical').length,
      averageTtfB: slowRequests.length > 0
        ? slowRequests.reduce((sum, r) => sum + r.metrics.ttfb, 0) / slowRequests.length
        : undefined,
      averageTotalTime: slowRequests.length > 0
        ? slowRequests.reduce((sum, r) => sum + r.metrics.totalTime, 0) / slowRequests.length
        : undefined,
    };
  }
}

// ===========================================
// 导出单例
// ===========================================

export const performanceMonitor = new PerformanceMonitor();

// ===========================================
// 性能监控中间件
// ===========================================

export function performanceMiddleware(
  monitor: PerformanceMonitor = performanceMonitor
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const startTime = Date.now();
    let firstByteTime: number | undefined;

    // 监听响应头发送
    res.on('header', () => {
      if (!firstByteTime) {
        firstByteTime = Date.now();
      }
    });

    // 监听响应完成
    res.on('finish', () => {
      const totalTime = Date.now() - startTime;

      const metrics: PerformanceMetrics = {
        ttfb: firstByteTime ? firstByteTime - startTime : totalTime,
        totalTime,
      };

      monitor.recordRequest(req, res, metrics);

      // 检查内存使用（定期）
      if (Math.random() < 0.01) { // 1% 概率检查
        monitor.checkMemoryUsage();
      }
    });

    next();
  };
}

// ===========================================
// 数据库查询监控包装器
// ===========================================

export function monitorDbQuery<T>(
  query: string,
  operation: () => Promise<T>,
  requestId?: string
): Promise<T> {
  const startTime = Date.now();

  return operation()
    .then((result) => {
      const duration = Date.now() - startTime;
      performanceMonitor.recordDbQuery(query, duration, requestId);
      return result;
    })
    .catch((error) => {
      const duration = Date.now() - startTime;
      performanceMonitor.recordDbQuery(query, duration, requestId);
      throw error;
    });
}

// ===========================================
// 事件循环延迟检查
// ===========================================

export function startEventLoopMonitoring(intervalMs = 5000): () => void {
  const interval = setInterval(async () => {
    const lag = await measureEventLoopLag();
    performanceMonitor.checkEventLoopLag(lag);
  }, intervalMs);

  return () => clearInterval(interval);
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

export default {
  performanceMonitor,
  performanceMiddleware,
  monitorDbQuery,
  startEventLoopMonitoring,
  measureEventLoopLag,
};
