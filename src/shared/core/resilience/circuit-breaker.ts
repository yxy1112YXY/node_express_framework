/**
 * 断路器模式 (Circuit Breaker)
 * 增强服务韧性和容错能力
 * 基于生产级最佳实践
 * 增强版本：慢速调用检测、自适应阈值、重试预算
 */

import { logger } from '../utils/logger.js';

// ===========================================
// 类型定义
// ===========================================

export enum CircuitState {
  CLOSED = 'CLOSED',      // 正常状态
  OPEN = 'OPEN',          // 熔断状态
  HALF_OPEN = 'HALF_OPEN', // 半开状态
}

export interface CircuitBreakerOptions {
  name: string;
  failureThreshold?: number;       // 失败次数阈值 (默认: 5)
  successThreshold?: number;       // 成功次数阈值 (默认: 2)
  timeout?: number;               // 超时时间 ms (默认: 60000)
  halfOpenMaxCalls?: number;      // 半开状态最大调用数 (默认: 3)
  resetTimeout?: number;          // 重置超时 ms (默认: 30000)
  // 增强选项
  slowCallThreshold?: number;     // 慢速调用阈值 ms (默认: 2000)
  slowCallVolumeThreshold?: number; // 慢速调用数量阈值 (默认: 3)
  permittedCallsInHalfOpen?: number; // 半开状态允许的调用数 (默认: 5)
  slidingWindowSize?: number;     // 滑动窗口大小 (默认: 100)
  minimumNumberOfCalls?: number;  // 最小调用数 (默认: 10)
  failureRateThreshold?: number;   // 失败率阈值 % (默认: 50)
  retryBudget?: {                  // 重试预算
    maxRetries?: number;
    windowMs?: number;
  };
}

export interface CircuitBreakerStats {
  name: string;
  state: CircuitState;
  failures: number;
  successes: number;
  pendingCalls: number;
  totalCalls: number;
  lastFailureTime?: number;
  lastSuccessTime?: number;
  // 增强统计
  slowCalls: number;
  slowCallRate: number;
  errorRate: number;
  averageResponseTime: number;
  retryBudget?: { remaining: number; max: number; windowEnd: number };
}

interface CallRecord {
  startTime: number;
  endTime?: number;
  duration?: number;
  success: boolean;
  slow: boolean;
}

// ===========================================
// 断路器事件
// ===========================================

export type CircuitBreakerEventType =
  | 'stateChange'
  | 'success'
  | 'failure'
  | 'timeout'
  | 'rejected'
  | 'call';

export interface CircuitBreakerEvent {
  type: CircuitBreakerEventType;
  state?: CircuitState;
  error?: Error;
  timestamp: number;
}

// ===========================================
// 断路器实现 (增强版)
// ===========================================

export class CircuitBreaker {
  private state: CircuitState = CircuitState.CLOSED;
  private failures = 0;
  private successes = 0;
  private pendingCalls = 0;
  private totalCalls = 0;
  private lastFailureTime?: number;
  private lastSuccessTime?: number;
  private halfOpenCalls = 0;
  private nextAttempt?: number;
  private listeners = new Map<CircuitBreakerEventType, Set<(event: CircuitBreakerEvent) => void>>();

  private readonly name: string;
  private readonly failureThreshold: number;
  private readonly successThreshold: number;
  private readonly timeout: number;
  private readonly halfOpenMaxCalls: number;
  private readonly resetTimeout: number;
  // 增强选项
  private readonly slowCallThreshold: number;
  private readonly slowCallVolumeThreshold: number;
  private readonly slidingWindowSize: number;
  private readonly minimumNumberOfCalls: number;
  private readonly failureRateThreshold: number;
  private readonly retryBudget?: { maxRetries: number; windowMs: number; retries: number[] };

  // 滑动窗口
  private callHistory: CallRecord[] = [];
  private slowCalls = 0;

  constructor(options: CircuitBreakerOptions) {
    this.name = options.name;
    this.failureThreshold = options.failureThreshold ?? 5;
    this.successThreshold = options.successThreshold ?? 2;
    this.timeout = options.timeout ?? 60000;
    this.halfOpenMaxCalls = options.halfOpenMaxCalls ?? 3;
    this.resetTimeout = options.resetTimeout ?? 30000;
    // 增强初始化
    this.slowCallThreshold = options.slowCallThreshold ?? 2000;
    this.slowCallVolumeThreshold = options.slowCallVolumeThreshold ?? 3;
    this.slidingWindowSize = options.slidingWindowSize ?? 100;
    this.minimumNumberOfCalls = options.minimumNumberOfCalls ?? 10;
    this.failureRateThreshold = options.failureRateThreshold ?? 50;
    if (options.retryBudget) {
      this.retryBudget = {
        maxRetries: options.retryBudget.maxRetries ?? 5,
        windowMs: options.retryBudget.windowMs ?? 60000,
        retries: [],
      };
    }
  }

  /**
   * 检查重试预算
   */
  canRetry(): boolean {
    if (!this.retryBudget) return false;

    const now = Date.now();
    // 清理过期记录
    this.retryBudget.retries = this.retryBudget.retries.filter(
      (t) => now - t < this.retryBudget!.windowMs
    );

    return this.retryBudget.retries.length < this.retryBudget.maxRetries;
  }

  /**
   * 记录重试
   */
  recordRetry(): void {
    if (this.retryBudget) {
      this.retryBudget.retries.push(Date.now());
    }
  }

  /**
   * 执行受保护的操作
   */
  async execute<T>(operation: () => Promise<T>): Promise<T> {
    // 检查状态
    if (this.state === CircuitState.OPEN) {
      if (this.shouldAttemptReset()) {
        this.transitionTo(CircuitState.HALF_OPEN);
      } else {
        throw new CircuitBreakerOpenError(
          `Circuit breaker '${this.name}' is OPEN. Next attempt: ${new Date(this.nextAttempt!).toISOString()}`
        );
      }
    }

    // 限制半开状态的调用数
    if (this.state === CircuitState.HALF_OPEN) {
      if (this.halfOpenCalls >= this.halfOpenMaxCalls) {
        this.emit('rejected', new Error('Circuit breaker is half-open, waiting for current calls to complete'));
        throw new CircuitBreakerOpenError(
          `Circuit breaker '${this.name}' is HALF_OPEN with ${this.halfOpenCalls} pending calls`
        );
      }
    }

    this.totalCalls++;
    this.pendingCalls++;

    const callStartTime = Date.now();
    const callRecord: CallRecord = {
      startTime: callStartTime,
      success: false,
      slow: false,
    };

    this.emit('call');

    return new Promise<T>((resolve, reject) => {
      const timeoutId = setTimeout(() => {
        const duration = Date.now() - callStartTime;
        callRecord.endTime = Date.now();
        callRecord.duration = duration;
        callRecord.slow = true;

        this.handleTimeout(callStartTime, callRecord);
        reject(new CircuitBreakerTimeoutError(`Operation timed out after ${this.timeout}ms`));
      }, this.timeout);

      operation()
        .then((result) => {
          clearTimeout(timeoutId);
          const duration = Date.now() - callStartTime;
          callRecord.endTime = Date.now();
          callRecord.duration = duration;
          callRecord.slow = duration > this.slowCallThreshold;

          this.handleSuccess(callRecord);
          resolve(result);
        })
        .catch((error) => {
          clearTimeout(timeoutId);
          const duration = Date.now() - callStartTime;
          callRecord.endTime = Date.now();
          callRecord.duration = duration;
          callRecord.slow = duration > this.slowCallThreshold;

          this.handleFailure(error, callRecord);
          reject(error);
        })
        .finally(() => {
          this.pendingCalls--;
          this.recordCall(callRecord);
        });
    });
  }

  /**
   * 记录调用
   */
  private recordCall(record: CallRecord): void {
    this.callHistory.push(record);

    // 限制滑动窗口大小
    if (this.callHistory.length > this.slidingWindowSize) {
      this.callHistory.shift();
    }

    // 更新慢速调用计数
    if (record.slow) {
      this.slowCalls++;
    }
  }

  /**
   * 计算错误率
   */
  private calculateErrorRate(): number {
    const now = Date.now();
    const relevantCalls = this.callHistory.filter(
      (c) => !c.success && now - c.startTime < this.slidingWindowSize * 1000
    );
    const totalRelevant = this.callHistory.filter(
      (c) => now - c.startTime < this.slidingWindowSize * 1000
    );

    return totalRelevant.length > 0 ? (relevantCalls.length / totalRelevant.length) * 100 : 0;
  }

  /**
   * 计算慢速调用率
   */
  private calculateSlowCallRate(): number {
    const now = Date.now();
    const recentCalls = this.callHistory.filter(
      (c) => now - c.startTime < this.slidingWindowSize * 1000
    );
    const slowRecentCalls = recentCalls.filter((c) => c.slow);

    return recentCalls.length > 0 ? (slowRecentCalls.length / recentCalls.length) * 100 : 0;
  }

  /**
   * 计算平均响应时间
   */
  private calculateAverageResponseTime(): number {
    const completedCalls = this.callHistory.filter((c) => c.duration !== undefined);
    if (completedCalls.length === 0) return 0;

    const total = completedCalls.reduce((sum, c) => sum + (c.duration || 0), 0);
    return total / completedCalls.length;
  }

  /**
   * 检查是否应该尝试重置
   */
  private shouldAttemptReset(): boolean {
    if (!this.nextAttempt) return true;
    return Date.now() >= this.nextAttempt;
  }

  /**
   * 处理成功
   */
  private handleSuccess(record: CallRecord): void {
    this.successes++;
    this.lastSuccessTime = Date.now();

    this.emit('success');

    if (this.state === CircuitState.HALF_OPEN) {
      this.halfOpenCalls++;

      if (this.successes >= this.successThreshold) {
        this.transitionTo(CircuitState.CLOSED);
      }
    }
  }

  /**
   * 处理失败
   */
  private handleFailure(error: Error, record: CallRecord): void {
    this.failures++;
    this.lastFailureTime = Date.now();

    this.emit('failure', error);

    if (this.state === CircuitState.CLOSED) {
      // 使用滑动窗口计算错误率
      const errorRate = this.calculateErrorRate();

      // 检查是否超过错误率阈值
      if (this.callHistory.length >= this.minimumNumberOfCalls && errorRate >= this.failureRateThreshold) {
        this.transitionTo(CircuitState.OPEN);
        logger.warn({
          circuitBreaker: this.name,
          errorRate,
          failureThreshold: this.failureRateThreshold,
          totalCalls: this.callHistory.length,
        }, 'Circuit breaker opened due to high error rate');
      } else if (this.failures >= this.failureThreshold) {
        this.transitionTo(CircuitState.OPEN);
      }
    } else if (this.state === CircuitState.HALF_OPEN) {
      this.transitionTo(CircuitState.OPEN);
    }
  }

  /**
   * 处理超时
   */
  private handleTimeout(startTime: number, record: CallRecord): void {
    const duration = Date.now() - startTime;
    this.failures++;
    this.lastFailureTime = Date.now();

    this.emit('timeout');

    if (this.state === CircuitState.HALF_OPEN) {
      this.transitionTo(CircuitState.OPEN);
    }
  }

  /**
   * 状态转换
   */
  private transitionTo(newState: CircuitState): void {
    const previousState = this.state;

    if (newState === CircuitState.OPEN) {
      this.nextAttempt = Date.now() + this.resetTimeout;
      this.halfOpenCalls = 0;
    } else if (newState === CircuitState.CLOSED) {
      this.failures = 0;
      this.successes = 0;
      this.nextAttempt = undefined;
      this.halfOpenCalls = 0;
      this.slowCalls = 0;
    } else if (newState === CircuitState.HALF_OPEN) {
      this.halfOpenCalls = 0;
      this.successes = 0;
    }

    this.state = newState;

    logger.info({
      circuitBreaker: this.name,
      previousState,
      newState,
      failures: this.failures,
    }, 'Circuit breaker state changed');

    this.emit('stateChange');
  }

  /**
   * 获取当前状态
   */
  getState(): CircuitState {
    return this.state;
  }

  /**
   * 获取统计数据
   */
  getStats(): CircuitBreakerStats {
    const stats: CircuitBreakerStats = {
      name: this.name,
      state: this.state,
      failures: this.failures,
      successes: this.successes,
      pendingCalls: this.pendingCalls,
      totalCalls: this.totalCalls,
      lastFailureTime: this.lastFailureTime,
      lastSuccessTime: this.lastSuccessTime,
      slowCalls: this.slowCalls,
      slowCallRate: this.calculateSlowCallRate(),
      errorRate: this.calculateErrorRate(),
      averageResponseTime: this.calculateAverageResponseTime(),
    };

    if (this.retryBudget) {
      const now = Date.now();
      const validRetries = this.retryBudget.retries.filter(
        (t) => now - t < this.retryBudget!.windowMs
      );
      stats.retryBudget = {
        remaining: this.retryBudget.maxRetries - validRetries.length,
        max: this.retryBudget.maxRetries,
        windowEnd: Math.max(...validRetries, now) + this.retryBudget.windowMs,
      };
    }

    return stats;
  }

  /**
   * 重置断路器
   */
  reset(): void {
    this.state = CircuitState.CLOSED;
    this.failures = 0;
    this.successes = 0;
    this.pendingCalls = 0;
    this.halfOpenCalls = 0;
    this.nextAttempt = undefined;
    this.lastFailureTime = undefined;
    this.lastSuccessTime = undefined;
    this.callHistory = [];
    this.slowCalls = 0;

    if (this.retryBudget) {
      this.retryBudget.retries = [];
    }

    logger.info({ circuitBreaker: this.name }, 'Circuit breaker reset');
  }

  /**
   * 添加事件监听器
   */
  on(event: CircuitBreakerEventType, listener: (event: CircuitBreakerEvent) => void): () => void {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event)!.add(listener);

    return () => {
      this.listeners.get(event)?.delete(listener);
    };
  }

  /**
   * 触发事件
   */
  private emit(event: CircuitBreakerEventType, error?: Error): void {
    const listeners = this.listeners.get(event);
    if (listeners) {
      const eventData: CircuitBreakerEvent = {
        type: event,
        state: this.state,
        error,
        timestamp: Date.now(),
      };
      for (const listener of listeners) {
        try {
          listener(eventData);
        } catch (err) {
          logger.error({ error: err, event }, 'Error in circuit breaker listener');
        }
      }
    }
  }
}

// ===========================================
// 断路器错误
// ===========================================

export class CircuitBreakerOpenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CircuitBreakerOpenError';
  }
}

export class CircuitBreakerTimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CircuitBreakerTimeoutError';
  }
}

// ===========================================
// 断路器工厂
// ===========================================

const circuitBreakers = new Map<string, CircuitBreaker>();

export function getCircuitBreaker(name: string, options?: Omit<CircuitBreakerOptions, 'name'>): CircuitBreaker {
  if (!circuitBreakers.has(name)) {
    circuitBreakers.set(name, new CircuitBreaker({ name, ...options }));
  }
  return circuitBreakers.get(name)!;
}

export function getAllCircuitBreakers(): Map<string, CircuitBreaker> {
  return new Map(circuitBreakers);
}

export function resetAllCircuitBreakers(): void {
  for (const breaker of circuitBreakers.values()) {
    breaker.reset();
  }
}

export default {
  CircuitBreaker,
  CircuitBreakerOpenError,
  CircuitBreakerTimeoutError,
  getCircuitBreaker,
  getAllCircuitBreakers,
  resetAllCircuitBreakers,
  CircuitState,
};
