/**
 * 业务指标模块
 * 记录用户注册/登录统计、API 调用成功率、业务关键指标
 */

import { EventEmitter } from 'events';
import { logger } from '../utils/logger.js';

// ===========================================
// 类型定义
// ===========================================

export interface BusinessMetrics {
  // 用户指标
  users: {
    total: number;
    active: number;
    registered: number;
    loggedIn: number;
  };
  // API 指标
  api: {
    totalRequests: number;
    successfulRequests: number;
    failedRequests: number;
    successRate: number;
    averageResponseTime: number;
  };
  // 业务指标
  business: {
    orders: number;
    payments: number;
    searches: number;
    uploads: number;
  };
  // 时间戳
  timestamp: number;
  periodStart: number;
  periodEnd: number;
}

export interface MetricRecord {
  name: string;
  value: number;
  labels?: Record<string, string>;
  timestamp: number;
}

// ===========================================
// 业务指标收集器
// ===========================================

class BusinessMetricsCollector extends EventEmitter {
  private metrics = new Map<string, MetricRecord[]>();
  private counters = new Map<string, number>();
  private gauges = new Map<string, number>();
  private histograms = new Map<string, number[]>();
  private readonly maxRecords = 10000;

  constructor() {
    super();
  }

  // ===========================================
  // 计数器
  // ===========================================

  /**
   * 增加计数器
   */
  increment(name: string, value = 1, labels?: Record<string, string>): void {
    const key = this.getKey(name, labels);
    const current = this.counters.get(key) || 0;
    this.counters.set(key, current + value);

    this.recordMetric(name, current + value, labels);
  }

  /**
   * 减少计数器
   */
  decrement(name: string, value = 1, labels?: Record<string, string>): void {
    const key = this.getKey(name, labels);
    const current = this.counters.get(key) || 0;
    this.counters.set(key, Math.max(0, current - value));

    this.recordMetric(name, Math.max(0, current - value), labels);
  }

  /**
   * 获取计数器值
   */
  getCounter(name: string, labels?: Record<string, string>): number {
    const key = this.getKey(name, labels);
    return this.counters.get(key) || 0;
  }

  // ===========================================
  // 仪表盘
  // ===========================================

  /**
   * 设置仪表盘值
   */
  setGauge(name: string, value: number, labels?: Record<string, string>): void {
    const key = this.getKey(name, labels);
    this.gauges.set(key, value);

    this.recordMetric(name, value, labels);
  }

  /**
   * 获取仪表盘值
   */
  getGauge(name: string, labels?: Record<string, string>): number {
    const key = this.getKey(name, labels);
    return this.gauges.get(key) || 0;
  }

  // ===========================================
  // 直方图
  // ===========================================

  /**
   * 记录直方图值
   */
  observe(name: string, value: number, labels?: Record<string, string>): void {
    const key = this.getKey(name, labels);

    if (!this.histograms.has(key)) {
      this.histograms.set(key, []);
    }

    const values = this.histograms.get(key)!;
    values.push(value);

    // 限制数组大小
    if (values.length > 1000) {
      values.shift();
    }
  }

  /**
   * 获取直方图统计
   */
  getHistogramStats(name: string, labels?: Record<string, string>): {
    count: number;
    sum: number;
    min: number;
    max: number;
    avg: number;
    p50: number;
    p90: number;
    p95: number;
    p99: number;
  } {
    const key = this.getKey(name, labels);
    const values = this.histograms.get(key) || [];

    if (values.length === 0) {
      return { count: 0, sum: 0, min: 0, max: 0, avg: 0, p50: 0, p90: 0, p95: 0, p99: 0 };
    }

    const sorted = [...values].sort((a, b) => a - b);
    const sum = sorted.reduce((a, b) => a + b, 0);

    return {
      count: sorted.length,
      sum,
      min: sorted[0],
      max: sorted[sorted.length - 1],
      avg: sum / sorted.length,
      p50: this.percentile(sorted, 50),
      p90: this.percentile(sorted, 90),
      p95: this.percentile(sorted, 95),
      p99: this.percentile(sorted, 99),
    };
  }

  private percentile(sorted: number[], p: number): number {
    const index = Math.ceil((p / 100) * sorted.length) - 1;
    return sorted[Math.max(0, index)];
  }

  // ===========================================
  // 记录指标
  // ===========================================

  private recordMetric(name: string, value: number, labels?: Record<string, string>): void {
    const record: MetricRecord = {
      name,
      value,
      labels,
      timestamp: Date.now(),
    };

    if (!this.metrics.has(name)) {
      this.metrics.set(name, []);
    }

    const records = this.metrics.get(name)!;
    records.push(record);

    // 限制总记录数
    if (records.length > this.maxRecords) {
      records.shift();
    }
  }

  // ===========================================
  // 辅助方法
  // ===========================================

  private getKey(name: string, labels?: Record<string, string>): string {
    if (!labels) return name;

    const labelStr = Object.entries(labels)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}="${v}"`)
      .join(',');

    return `${name}{${labelStr}}`;
  }

  // ===========================================
  // 获取所有指标
  // ===========================================

  /**
   * 获取当前指标快照
   */
  getSnapshot(): BusinessMetrics {
    const now = Date.now();
    const periodStart = now - 3600000; // 最近 1 小时

    return {
      users: {
        total: this.getGauge('users_total'),
        active: this.getGauge('users_active'),
        registered: this.getCounter('users_registered_total'),
        loggedIn: this.getGauge('users_logged_in'),
      },
      api: {
        totalRequests: this.getCounter('api_requests_total'),
        successfulRequests: this.getCounter('api_requests_success'),
        failedRequests: this.getCounter('api_requests_failed'),
        successRate: this.calculateSuccessRate(),
        averageResponseTime: this.getHistogramStats('api_response_time').avg,
      },
      business: {
        orders: this.getCounter('business_orders_total'),
        payments: this.getCounter('business_payments_total'),
        searches: this.getCounter('business_searches_total'),
        uploads: this.getCounter('business_uploads_total'),
      },
      timestamp: now,
      periodStart,
      periodEnd: now,
    };
  }

  /**
   * 计算成功率
   */
  private calculateSuccessRate(): number {
    const total = this.getCounter('api_requests_total');
    const failed = this.getCounter('api_requests_failed');

    return total > 0 ? ((total - failed) / total) * 100 : 100;
  }

  /**
   * 获取 Prometheus 格式的指标
   */
  toPrometheusFormat(): string {
    const lines: string[] = [];

    // 添加计数器
    for (const [key, value] of this.counters) {
      lines.push(`# TYPE ${key} counter`);
      lines.push(`${key} ${value}`);
    }

    // 添加仪表盘
    for (const [key, value] of this.gauges) {
      lines.push(`# TYPE ${key} gauge`);
      lines.push(`${key} ${value}`);
    }

    // 添加直方图
    for (const [key] of this.histograms) {
      const stats = this.getHistogramStats(key);
      lines.push(`# TYPE ${key} histogram`);
      lines.push(`${key}_count ${stats.count}`);
      lines.push(`${key}_sum ${stats.sum}`);
      lines.push(`${key}_avg ${stats.avg}`);
    }

    return lines.join('\n');
  }

  /**
   * 重置所有指标
   */
  reset(): void {
    this.counters.clear();
    this.gauges.clear();
    this.histograms.clear();
    this.metrics.clear();
  }
}

// ===========================================
// 导出单例
// ===========================================

export const businessMetrics = new BusinessMetricsCollector();

// ===========================================
// 便捷函数
// ===========================================

// 用户指标
export function recordUserRegistration(): void {
  businessMetrics.increment('users_registered_total');
  businessMetrics.setGauge('users_total', businessMetrics.getCounter('users_registered_total'));
}

export function recordUserLogin(): void {
  businessMetrics.increment('users_logged_in_total');
  businessMetrics.setGauge('users_logged_in', businessMetrics.getGauge('users_logged_in') + 1);
}

export function recordUserLogout(): void {
  businessMetrics.setGauge('users_logged_in', Math.max(0, businessMetrics.getGauge('users_logged_in') - 1));
}

// API 指标
export function recordApiRequest(success: boolean, responseTime?: number): void {
  businessMetrics.increment('api_requests_total');
  businessMetrics.increment('api_requests_success');
  if (responseTime !== undefined) {
    businessMetrics.observe('api_response_time', responseTime);
  }
}

export function recordApiError(): void {
  businessMetrics.increment('api_requests_failed');
}

// 业务指标
export function recordOrder(): void {
  businessMetrics.increment('business_orders_total');
}

export function recordPayment(): void {
  businessMetrics.increment('business_payments_total');
}

export function recordSearch(): void {
  businessMetrics.increment('business_searches_total');
}

export function recordUpload(): void {
  businessMetrics.increment('business_uploads_total');
}

// 通用指标
export function incrementCounter(name: string, value?: number, labels?: Record<string, string>): void {
  businessMetrics.increment(name, value, labels);
}

export function setGauge(name: string, value: number, labels?: Record<string, string>): void {
  businessMetrics.setGauge(name, value, labels);
}

export function observeHistogram(name: string, value: number, labels?: Record<string, string>): void {
  businessMetrics.observe(name, value, labels);
}

export default {
  businessMetrics,
  recordUserRegistration,
  recordUserLogin,
  recordUserLogout,
  recordApiRequest,
  recordApiError,
  recordOrder,
  recordPayment,
  recordSearch,
  recordUpload,
  incrementCounter,
  setGauge,
  observeHistogram,
};
