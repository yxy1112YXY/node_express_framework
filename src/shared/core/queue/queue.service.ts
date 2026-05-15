/**
 * 任务队列系统 - 基于 Redis 的异步任务处理
 * 支持延迟任务、重试、死信队列、优先级
 */

import { config } from '../config/env.js';
import { logger } from '../utils/logger.js';
import { v4 as uuidv4 } from 'uuid';

// ===========================================
// 类型定义
// ===========================================

export type TaskStatus = 'pending' | 'delayed' | 'processing' | 'completed' | 'failed' | 'retrying';
export type TaskPriority = 'low' | 'normal' | 'high' | 'critical';

export interface Task<T = unknown> {
  id: string;
  name: string;
  payload: T;
  status: TaskStatus;
  priority: TaskPriority;
  attempts: number;
  maxAttempts: number;
  delay?: number; // 延迟执行的毫秒数
  backoff?: {
    type: 'fixed' | 'exponential';
    delay: number;
  };
  createdAt: number;
  scheduledAt?: number;
  startedAt?: number;
  completedAt?: number;
  failedAt?: number;
  error?: string;
  result?: unknown;
  metadata?: Record<string, unknown>;
}

export interface TaskOptions {
  priority?: TaskPriority;
  maxAttempts?: number;
  delay?: number;
  backoff?: {
    type: 'fixed' | 'exponential';
    delay: number;
  };
  timeout?: number; // 任务超时时间(毫秒)
  metadata?: Record<string, unknown>;
}

export interface TaskHandler<T = unknown> {
  (payload: T, task: Task<T>): Promise<void>;
}

export interface QueueOptions {
  name: string;
  redis?: {
    host?: string;
    port?: number;
    url?: string;
  };
  defaultJobOptions?: {
    maxAttempts?: number;
    backoff?: {
      type: 'fixed' | 'exponential';
      delay: number;
    };
  };
}

// ===========================================
// 任务结果
// ===========================================

export interface TaskResult {
  id: string;
  success: boolean;
  result?: unknown;
  error?: string;
  duration?: number;
  attempts: number;
}

// ===========================================
// 内存队列实现 (带 Redis 持久化接口)
// ===========================================

interface QueueStats {
  waiting: number;
  active: number;
  completed: number;
  failed: number;
  delayed: number;
  paused: number;
}

class MemoryQueue<T = unknown> {
  private name: string;
  private waiting: Task<T>[] = [];
  private active: Task<T> | null = null;
  private completed: Task<T>[] = [];
  private failed: Task<T>[] = [];
  private delayed: Map<string, Task<T>> = new Map();
  private paused = false;
  private handlers = new Map<string, TaskHandler<T>>();
  private processing = false;
  private processingInterval: NodeJS.Timeout | null = null;
  private readonly PROCESS_INTERVAL = 100; // 100ms

  constructor(name: string) {
    this.name = name;
  }

  /**
   * 注册任务处理器
   */
  process(name: string, handler: TaskHandler<T>): void {
    this.handlers.set(name, handler);
    logger.info({ queue: this.name, taskName: name }, 'Task handler registered');
  }

  /**
   * 添加任务
   */
  async add(name: string, payload: T, options: TaskOptions = {}): Promise<string> {
    const {
      priority = 'normal',
      maxAttempts = 3,
      delay = 0,
      backoff,
      metadata,
    } = options;

    const task: Task<T> = {
      id: uuidv4(),
      name,
      payload,
      status: delay > 0 ? 'delayed' : 'pending',
      priority,
      attempts: 0,
      maxAttempts,
      delay,
      backoff,
      createdAt: Date.now(),
      scheduledAt: delay > 0 ? Date.now() + delay : Date.now(),
      metadata,
    };

    if (delay > 0) {
      this.delayed.set(task.id, task);
      // 设置延迟执行
      setTimeout(() => {
        this.delayed.delete(task.id);
        this.waiting.push(task);
        task.status = 'pending';
      }, delay);
    } else {
      this.waiting.push(task);
    }

    // 按优先级排序
    this.sortWaiting();

    logger.debug({ queue: this.name, taskId: task.id, taskName: name }, 'Task added');

    return task.id;
  }

  /**
   * 批量添加任务
   */
  async addBulk(tasks: Array<{ name: string; payload: T; options?: TaskOptions }>): Promise<string[]> {
    const ids: string[] = [];
    for (const task of tasks) {
      const id = await this.add(task.name, task.payload, task.options);
      ids.push(id);
    }
    return ids;
  }

  /**
   * 立即处理一个任务
   */
  private async processOne(): Promise<void> {
    if (this.paused || this.waiting.length === 0) {
      return;
    }

    const task = this.waiting.shift()!;
    this.active = task;
    task.status = 'processing';
    task.startedAt = Date.now();
    task.attempts++;

    const handler = this.handlers.get(task.name);

    if (!handler) {
      task.status = 'failed';
      task.error = `No handler registered for task: ${task.name}`;
      task.failedAt = Date.now();
      this.failed.push(task);
      logger.error({ queue: this.name, taskId: task.id, taskName: task.name }, 'Task failed: no handler');
      return;
    }

    try {
      const timeout = (task.metadata?.timeout as number) || 30000;
      await Promise.race([
        handler(task.payload, task),
        new Promise<void>((_, reject) =>
          setTimeout(() => reject(new Error('Task timeout')), timeout)
        ),
      ]);

      task.status = 'completed';
      task.completedAt = Date.now();
      task.result = { success: true };
      this.completed.push(task);

      logger.debug({ queue: this.name, taskId: task.id, taskName: task.name }, 'Task completed');
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      task.error = errorMessage;

      if (task.attempts < task.maxAttempts) {
        // 需要重试
        task.status = 'retrying';
        const retryDelay = this.calculateBackoff(task);

        setTimeout(() => {
          task.status = 'pending';
          this.waiting.push(task);
          this.sortWaiting();
        }, retryDelay);

        logger.warn({ queue: this.name, taskId: task.id, taskName: task.name, attempt: task.attempts }, 'Task retry scheduled');
      } else {
        // 超过最大重试次数
        task.status = 'failed';
        task.failedAt = Date.now();
        this.failed.push(task);

        logger.error({ queue: this.name, taskId: task.id, taskName: task.name }, 'Task failed after max attempts');
      }
    } finally {
      this.active = null;
    }
  }

  /**
   * 计算重试延迟
   */
  private calculateBackoff(task: Task<T>): number {
    if (!task.backoff) {
      return 1000; // 默认 1 秒
    }

    const { type, delay } = task.backoff;
    if (type === 'fixed') {
      return delay;
    }

    // 指数退避
    return delay * Math.pow(2, task.attempts - 1);
  }

  /**
   * 按优先级排序
   */
  private sortWaiting(): void {
    const priorityOrder: Record<TaskPriority, number> = {
      critical: 0,
      high: 1,
      normal: 2,
      low: 3,
    };

    this.waiting.sort((a, b) => {
      // 首先按优先级
      const priorityDiff = priorityOrder[a.priority] - priorityOrder[b.priority];
      if (priorityDiff !== 0) return priorityDiff;

      // 然后按创建时间
      return a.createdAt - b.createdAt;
    });
  }

  /**
   * 启动处理循环
   */
  start(): void {
    if (this.processing) return;
    this.processing = true;
    this.processingInterval = setInterval(() => this.processOne(), this.PROCESS_INTERVAL);
    logger.info({ queue: this.name }, 'Queue processing started');
  }

  /**
   * 停止处理
   */
  pause(): void {
    this.paused = true;
    logger.info({ queue: this.name }, 'Queue paused');
  }

  /**
   * 恢复处理
   */
  resume(): void {
    this.paused = false;
    logger.info({ queue: this.name }, 'Queue resumed');
  }

  /**
   * 清空队列
   */
  async clear(): Promise<void> {
    this.waiting = [];
    this.completed = [];
    this.failed = [];
    this.delayed.clear();
    logger.info({ queue: this.name }, 'Queue cleared');
  }

  /**
   * 获取任务
   */
  async getTask(taskId: string): Promise<Task<T> | null> {
    const allTasks = [...this.waiting, ...this.completed, ...this.failed];
    return allTasks.find((t) => t.id === taskId) || null;
  }

  /**
   * 获取队列统计
   */
  getStats(): QueueStats {
    return {
      waiting: this.waiting.length,
      active: this.active ? 1 : 0,
      completed: this.completed.length,
      failed: this.failed.length,
      delayed: this.delayed.size,
      paused: this.paused ? 1 : 0,
    };
  }

  /**
   * 获取最近完成的任务
   */
  getRecentCompleted(limit = 10): Task<T>[] {
    return this.completed.slice(-limit).reverse();
  }

  /**
   * 获取最近失败的任务
   */
  getRecentFailed(limit = 10): Task<T>[] {
    return this.failed.slice(-limit).reverse();
  }

  /**
   * 重试失败的任务
   */
  async retryFailed(): Promise<number> {
    let count = 0;
    for (const task of this.failed) {
      task.attempts = 0;
      task.status = 'pending';
      task.error = undefined;
      task.failedAt = undefined;
      this.waiting.push(task);
      count++;
    }
    this.failed = [];
    this.sortWaiting();
    return count;
  }

  /**
   * 停止队列
   */
  async close(): Promise<void> {
    if (this.processingInterval) {
      clearInterval(this.processingInterval);
      this.processingInterval = null;
    }
    this.processing = false;
    logger.info({ queue: this.name }, 'Queue closed');
  }
}

// ===========================================
// 任务队列管理器
// ===========================================

class QueueManager {
  private queues = new Map<string, MemoryQueue>();
  private started = false;

  /**
   * 创建或获取队列
   */
  queue<T = unknown>(name: string): MemoryQueue<T> {
    if (!this.queues.has(name)) {
      this.queues.set(name, new MemoryQueue<T>(name));
    }
    return this.queues.get(name) as MemoryQueue<T>;
  }

  /**
   * 获取队列
   */
  getQueue<T = unknown>(name: string): MemoryQueue<T> | undefined {
    return this.queues.get(name) as MemoryQueue<T> | undefined;
  }

  /**
   * 获取所有队列统计
   */
  getAllStats(): Record<string, QueueStats> {
    const stats: Record<string, QueueStats> = {};
    for (const [name, queue] of this.queues) {
      stats[name] = queue.getStats();
    }
    return stats;
  }

  /**
   * 启动所有队列
   */
  startAll(): void {
    for (const queue of this.queues.values()) {
      queue.start();
    }
    this.started = true;
    logger.info('All queues started');
  }

  /**
   * 停止所有队列
   */
  async stopAll(): Promise<void> {
    for (const queue of this.queues.values()) {
      await queue.close();
    }
    this.started = false;
    logger.info('All queues stopped');
  }

  /**
   * 获取总体统计
   */
  getTotalStats(): QueueStats {
    const totals: QueueStats = {
      waiting: 0,
      active: 0,
      completed: 0,
      failed: 0,
      delayed: 0,
      paused: 0,
    };

    for (const stats of this.getAllStats().values()) {
      totals.waiting += stats.waiting;
      totals.active += stats.active;
      totals.completed += stats.completed;
      totals.failed += stats.failed;
      totals.delayed += stats.delayed;
      totals.paused += stats.paused;
    }

    return totals;
  }
}

// ===========================================
// 导出单例和工厂
// ===========================================

export const queueManager = new QueueManager();

/**
 * 创建队列
 */
export function createQueue<T = unknown>(name: string): MemoryQueue<T> {
  return queueManager.queue<T>(name);
}

/**
 * 常用队列
 */
export const emailQueue = createQueue<{
  to: string;
  subject: string;
  template: string;
  data?: Record<string, unknown>;
}>('emails');

export const notificationQueue = createQueue<{
  userId: string;
  type: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
}>('notifications');

export const exportQueue = createQueue<{
  userId: string;
  format: 'csv' | 'xlsx' | 'pdf';
  query: Record<string, unknown>;
}>('exports');

// ===========================================
// 任务装饰器工厂
// ===========================================

type TaskMethod<T = unknown> = (payload: T, task: Task<T>) => Promise<void>;

export function TaskHandler<T = unknown>(
  queue: MemoryQueue<T>,
  name: string,
  options: { maxAttempts?: number; backoff?: { type: 'fixed' | 'exponential'; delay: number } } = {}
): MethodDecorator {
  return function (
    _target: object,
    _propertyKey: string | symbol,
    descriptor: PropertyDescriptor
  ) {
    const originalMethod = descriptor.value as TaskMethod<T>;

    queue.process(name, async (payload, task) => {
      try {
        await originalMethod(payload, { ...task, payload });
      } catch (error) {
        logger.error({ error, taskName: name }, 'Task handler error');
        throw error;
      }
    });

    return descriptor;
  };
}

// ===========================================
// 便捷函数
// ===========================================

/**
 * 添加任务到默认队列
 */
export async function addTask<T>(
  queueName: string,
  taskName: string,
  payload: T,
  options?: TaskOptions
): Promise<string> {
  const queue = createQueue(queueName);
  return queue.add(taskName, payload, options);
}

/**
 * 调度延迟任务
 */
export async function scheduleTask<T>(
  queueName: string,
  taskName: string,
  payload: T,
  delay: number,
  options?: Omit<TaskOptions, 'delay'>
): Promise<string> {
  const queue = createQueue(queueName);
  return queue.add(taskName, payload, { ...options, delay });
}

/**
 * 调度定时任务 (Cron 风格)
 */
export function scheduleCron<T>(
  queueName: string,
  taskName: string,
  payload: T,
  intervalMs: number
): () => void {
  const intervalId = setInterval(() => {
    addTask(queueName, taskName, payload);
  }, intervalMs);

  return () => clearInterval(intervalId);
}

export default {
  manager: queueManager,
  queue: createQueue,
  addTask,
  scheduleTask,
  scheduleCron,
  emailQueue,
  notificationQueue,
  exportQueue,
};
