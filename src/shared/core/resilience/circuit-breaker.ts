/**
 * 断路器模式 (Circuit Breaker)
 * 增强服务韧性和容错能力
 * 基于生产级最佳实践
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
}

interface CallRecord {
  startTime: number;
  resolve: (value: any) => void;
  reject: (error: Error) => void;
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
// 断路器实现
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

  private pendingCallRecords: CallRecord[] = [];

  constructor(options: CircuitBreakerOptions) {
    this.name = options.name;
    this.failureThreshold = options.failureThreshold ?? 5;
    this.successThreshold = options.successThreshold ?? 2;
    this.timeout = options.timeout ?? 60000;
    this.halfOpenMaxCalls = options.halfOpenMaxCalls ?? 3;
    this.resetTimeout = options.resetTimeout ?? 30000;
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
    this.emit('call');

    return new Promise<T>((resolve, reject) => {
      const timeoutId = setTimeout(() => {
        this.handleTimeout(callStartTime);
        reject(new CircuitBreakerTimeoutError(`Operation timed out after ${this.timeout}ms`));
      }, this.timeout);

      operation()
        .then((result) => {
          clearTimeout(timeoutId);
          this.handleSuccess();
          resolve(result);
        })
        .catch((error) => {
          clearTimeout(timeoutId);
          this.handleFailure(error);
          reject(error);
        })
        .finally(() => {
          this.pendingCalls--;
        });
    });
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
  private handleSuccess(): void {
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
  private handleFailure(error: Error): void {
    this.failures++;
    this.lastFailureTime = Date.now();

    this.emit('failure', error);

    if (this.state === CircuitState.CLOSED) {
      if (this.failures >= this.failureThreshold) {
        this.transitionTo(CircuitState.OPEN);
      }
    } else if (this.state === CircuitState.HALF_OPEN) {
      this.transitionTo(CircuitState.OPEN);
    }
  }

  /**
   * 处理超时
   */
  private handleTimeout(startTime: number): void {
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
    return {
      name: this.name,
      state: this.state,
      failures: this.failures,
      successes: this.successes,
      pendingCalls: this.pendingCalls,
      totalCalls: this.totalCalls,
      lastFailureTime: this.lastFailureTime,
      lastSuccessTime: this.lastSuccessTime,
    };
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
    this.pendingCallRecords = [];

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
