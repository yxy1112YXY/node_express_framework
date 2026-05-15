/**
 * 背压处理模块
 * 实现请求队列管理、并发连接限制、优雅降级策略
 */

import { Request, Response, NextFunction } from 'express';
import { EventEmitter } from 'events';
import { logger } from '../utils/logger.js';
import { config } from '../config/env.js';

// ===========================================
// 类型定义
// ===========================================

export interface BackpressureConfig {
  maxConcurrentRequests: number;
  maxQueueSize: number;
  queueTimeout: number;
  enableGracefulDegradation?: boolean;
  degradationStrategies?: DegradationStrategy[];
}

export interface DegradationStrategy {
  name: string;
  condition: (stats: BackpressureStats) => boolean;
  action: (req: Request, res: Response) => void;
  priority: number;
}

export interface BackpressureStats {
  activeRequests: number;
  queuedRequests: number;
  completedRequests: number;
  rejectedRequests: number;
  averageResponseTime: number;
  queueWaitTime: number;
  memoryUsage: NodeJS.MemoryUsage;
  eventLoopLag: number;
}

export interface QueuedRequest {
  req: Request;
  res: Response;
  enqueuedAt: number;
  resolve: () => void;
  reject: (error: Error) => void;
}

// ===========================================
// 背压状态
// ===========================================

enum BackpressureState {
  NORMAL = 'normal',
  LOADED = 'loaded',
  OVERLOADED = 'overloaded',
  DEGRADED = 'degraded',
}

// ===========================================
// 背压处理器
// ===========================================

class BackpressureHandler extends EventEmitter {
  private config: BackpressureConfig;
  private state: BackpressureState = BackpressureState.NORMAL;
  private activeRequests = 0;
  private queuedRequests: QueuedRequest[] = [];
  private completedRequests = 0;
  private rejectedRequests = 0;
  private responseTimes: number[] = [];
  private maxResponseTimes = 100;
  private processingInterval: NodeJS.Timeout | null = null;

  constructor(config: BackpressureConfig) {
    super();
    this.config = config;
    this.startProcessing();
  }

  /**
   * 检查是否可以处理请求
   */
  canAccept(): boolean {
    const totalInSystem = this.activeRequests + this.queuedRequests.length;
    return totalInSystem < this.config.maxConcurrentRequests + this.config.maxQueueSize;
  }

  /**
   * 检查是否应该拒绝请求
   */
  shouldReject(): boolean {
    return this.queuedRequests.length >= this.config.maxQueueSize;
  }

  /**
   * 入队请求
   */
  enqueue(req: Request, res: Response): Promise<void> {
    return new Promise((resolve, reject) => {
      const queued: QueuedRequest = {
        req,
        res,
        enqueuedAt: Date.now(),
        resolve,
        reject,
      };

      this.queuedRequests.push(queued);

      logger.debug({
        requestId: req.requestId,
        queueLength: this.queuedRequests.length,
      }, 'Request queued for backpressure');

      // 设置队列超时
      setTimeout(() => {
        const index = this.queuedRequests.indexOf(queued);
        if (index !== -1) {
          this.queuedRequests.splice(index, 1);
          this.rejectedRequests++;
          queued.reject(new Error('Queue timeout'));
        }
      }, this.config.queueTimeout);
    });
  }

  /**
   * 请求开始处理
   */
  startProcessing(req?: Request): void {
    this.activeRequests++;

    if (req) {
      (req as any).processingStartedAt = Date.now();
    }

    this.updateState();
  }

  /**
   * 请求处理完成
   */
  finishProcessing(req?: Request): void {
    this.activeRequests--;
    this.completedRequests++;

    if (req && (req as any).processingStartedAt) {
      const duration = Date.now() - (req as any).processingStartedAt;
      this.responseTimes.push(duration);

      // 限制数组大小
      if (this.responseTimes.length > this.maxResponseTimes) {
        this.responseTimes.shift();
      }
    }

    this.updateState();
    this.processQueue();

    this.emit('requestComplete', { activeRequests: this.activeRequests });
  }

  /**
   * 处理队列中的请求
   */
  private processQueue(): void {
    while (
      this.queuedRequests.length > 0 &&
      this.activeRequests < this.config.maxConcurrentRequests
    ) {
      const next = this.queuedRequests.shift();
      if (next) {
        next.resolve();
      }
    }
  }

  /**
   * 启动队列处理循环
   */
  private startProcessing(): void {
    this.processingInterval = setInterval(() => {
      this.processQueue();
    }, 100);
  }

  /**
   * 更新背压状态
   */
  private updateState(): void {
    const previousState = this.state;

    const loadFactor = this.activeRequests / this.config.maxConcurrentRequests;

    if (loadFactor < 0.5) {
      this.state = BackpressureState.NORMAL;
    } else if (loadFactor < 0.8) {
      this.state = BackpressureState.LOADED;
    } else if (loadFactor < 1.0) {
      this.state = BackpressureState.OVERLOADED;
    } else {
      this.state = BackpressureState.DEGRADED;
    }

    if (previousState !== this.state) {
      logger.warn({
        previousState,
        newState: this.state,
        activeRequests: this.activeRequests,
        queuedRequests: this.queuedRequests.length,
      }, 'Backpressure state changed');

      this.emit('stateChange', this.state);
    }
  }

  /**
   * 获取统计数据
   */
  getStats(): BackpressureStats {
    const avgResponseTime = this.responseTimes.length > 0
      ? this.responseTimes.reduce((a, b) => a + b, 0) / this.responseTimes.length
      : 0;

    const queueWaitTime = this.queuedRequests.length > 0
      ? Date.now() - this.queuedRequests[0].enqueuedAt
      : 0;

    return {
      activeRequests: this.activeRequests,
      queuedRequests: this.queuedRequests.length,
      completedRequests: this.completedRequests,
      rejectedRequests: this.rejectedRequests,
      averageResponseTime: avgResponseTime,
      queueWaitTime,
      memoryUsage: process.memoryUsage(),
      eventLoopLag: 0, // 需要单独测量
    };
  }

  /**
   * 获取当前状态
   */
  getState(): BackpressureState {
    return this.state;
  }

  /**
   * 重置统计
   */
  reset(): void {
    this.activeRequests = 0;
    this.completedRequests = 0;
    this.rejectedRequests = 0;
    this.responseTimes = [];
    this.queuedRequests = [];
    this.state = BackpressureState.NORMAL;
  }

  /**
   * 更新配置
   */
  updateConfig(config: Partial<BackpressureConfig>): void {
    this.config = { ...this.config, ...config };
  }

  /**
   * 关闭
   */
  close(): void {
    if (this.processingInterval) {
      clearInterval(this.processingInterval);
      this.processingInterval = null;
    }

    // 拒绝所有排队的请求
    for (const queued of this.queuedRequests) {
      queued.reject(new Error('Server shutting down'));
    }
    this.queuedRequests = [];
  }
}

// ===========================================
// 预配置背压处理器
// ===========================================

const defaultConfig: BackpressureConfig = {
  maxConcurrentRequests: 100,
  maxQueueSize: 50,
  queueTimeout: 30000,
  enableGracefulDegradation: true,
};

export const backpressureHandler = new BackpressureHandler(defaultConfig);

// ===========================================
// 背压中间件
// ===========================================

export function backpressureMiddleware(options?: Partial<BackpressureConfig>) {
  if (options) {
    backpressureHandler.updateConfig(options);
  }

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const handler = backpressureHandler;

    // 检查是否应该拒绝请求
    if (handler.shouldReject()) {
      logger.warn({
        requestId: req.requestId,
        ip: req.ip,
        url: req.url,
      }, 'Request rejected due to backpressure');

      res.status(503).json({
        success: false,
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message: '服务器负载过高，请稍后再试',
          requestId: req.requestId,
          retryAfter: 5,
        },
      });
      return;
    }

    // 检查是否需要排队
    if (!handler.canAccept()) {
      try {
        await handler.enqueue(req, res);
      } catch (error) {
        res.status(503).json({
          success: false,
          error: {
            code: 'QUEUE_TIMEOUT',
            message: '请求排队超时',
            requestId: req.requestId,
          },
        });
        return;
      }
    }

    // 开始处理
    handler.startProcessing(req);

    // 确保完成后清理
    res.on('finish', () => handler.finishProcessing(req));
    res.on('close', () => handler.finishProcessing(req));

    next();
  };
}

// ===========================================
// 优雅降级策略
// ===========================================

export const GRACEFUL_DEGRADATION_STRATEGIES: DegradationStrategy[] = [
  {
    name: 'disable_non_essential_features',
    condition: (stats) => stats.activeRequests > 80,
    action: (_req, res) => {
      res.setHeader('X-Degradation', 'non-essential-disabled');
    },
    priority: 1,
  },
  {
    name: 'reduce_response_detail',
    condition: (stats) => stats.queueWaitTime > 5000,
    action: (_req, res) => {
      res.setHeader('X-Degradation', 'reduced-detail');
    },
    priority: 2,
  },
  {
    name: 'enable_caching',
    condition: (stats) => stats.averageResponseTime > 2000,
    action: (_req, res) => {
      res.setHeader('X-Degradation', 'caching-enabled');
    },
    priority: 3,
  },
];

// ===========================================
// 导出
// ===========================================

export default {
  backpressureHandler,
  backpressureMiddleware,
  BackpressureHandler,
  BackpressureState,
  GRACEFUL_DEGRADATION_STRATEGIES,
};
