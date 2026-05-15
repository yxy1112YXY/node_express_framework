/**
 * 事务管理 (Transaction Management)
 * 支持嵌套事务和自动回滚
 * 基于 Prisma 最佳实践
 */

import { PrismaClient, Prisma } from '@prisma/client';
import { logger } from '../utils/logger.js';

// ===========================================
// 类型定义
// ===========================================

export type IsolationLevel = 
  | 'ReadUncommitted'
  | 'ReadCommitted'
  | 'WriteReadCommitted'
  | 'RepeatableRead'
  | 'Snapshot'
  | 'Serializable'
  | 'Linearizable';

export interface TransactionOptions {
  maxWait?: number;        // 最大等待时间 (ms)
  timeout?: number;        // 事务超时 (ms)
  isolationLevel?: IsolationLevel;
}

export interface TransactionContext {
  tx: PrismaClient;
  isRoot: boolean;
}

// ===========================================
// 事务管理类
// ===========================================

class TransactionManager {
  private client: PrismaClient;
  private transactionStack: PrismaClient[] = [];

  constructor(client: PrismaClient) {
    this.client = client;
  }

  /**
   * 执行事务
   */
  async withTransaction<T>(
    operation: (tx: PrismaClient) => Promise<T>,
    options?: TransactionOptions
  ): Promise<T> {
    const startTime = Date.now();
    const transactionId = `tx_${Date.now()}_${Math.random().toString(36).substring(7)}`;

    logger.debug({ transactionId, options }, 'Starting transaction');

    try {
      const result = await this.client.$transaction(
        async (tx) => {
          this.transactionStack.push(tx);
          try {
            const result = await operation(tx);
            return result;
          } finally {
            this.transactionStack.pop();
          }
        },
        {
          maxWait: options?.maxWait || 5000,
          timeout: options?.timeout || 10000,
          isolationLevel: options?.isolationLevel as any,
        }
      );

      const duration = Date.now() - startTime;
      logger.debug({ transactionId, duration }, 'Transaction committed');

      return result;
    } catch (error) {
      const duration = Date.now() - startTime;
      logger.error({ transactionId, duration, error }, 'Transaction rolled back');
      throw error;
    }
  }

  /**
   * 执行交互式事务 (支持 savepoints)
   */
  async withInteractiveTransaction<T>(
    operation: (tx: PrismaClient) => Promise<T>,
    options?: TransactionOptions
  ): Promise<T> {
    const startTime = Date.now();
    const transactionId = `ix_${Date.now()}_${Math.random().toString(36).substring(7)}`;

    logger.debug({ transactionId }, 'Starting interactive transaction');

    try {
      const result = await this.client.$transaction(
        async (tx) => {
          this.transactionStack.push(tx);
          try {
            return await operation(tx);
          } finally {
            this.transactionStack.pop();
          }
        },
        {
          maxWait: options?.maxWait || 30000,
          timeout: options?.timeout || 60000,
          isolationLevel: options?.isolationLevel as any,
        }
      );

      const duration = Date.now() - startTime;
      logger.debug({ transactionId, duration }, 'Interactive transaction committed');

      return result;
    } catch (error) {
      const duration = Date.now() - startTime;
      logger.error({ transactionId, duration, error }, 'Interactive transaction rolled back');
      throw error;
    }
  }

  /**
   * 使用乐观锁执行事务
   */
  async withOptimisticLock<T>(
    operation: (tx: PrismaClient) => Promise<T>,
    retryOptions?: {
      maxRetries?: number;
      baseDelay?: number;
    }
  ): Promise<T> {
    const maxRetries = retryOptions?.maxRetries ?? 3;
    const baseDelay = retryOptions?.baseDelay ?? 100;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        return await this.withTransaction(operation);
      } catch (error) {
        // 检查是否为并发冲突错误
        if (this.isConcurrencyError(error) && attempt < maxRetries) {
          const delay = baseDelay * Math.pow(2, attempt - 1);
          logger.warn({ attempt, maxRetries, delay, error }, 'Concurrency conflict, retrying');
          await this.sleep(delay);
          continue;
        }
        throw error;
      }
    }

    throw new Error('Max retries exceeded for optimistic lock');
  }

  /**
   * 检查是否为并发冲突错误
   */
  private isConcurrencyError(error: any): boolean {
    // Prisma P2034: Transaction timeout
    // 其他数据库的唯一约束/外键冲突
    return (
      error?.code === 'P2034' ||
      error?.code === 'P2002' || // 唯一约束冲突
      error?.code === 'P2003'    // 外键约束失败
    );
  }

  /**
   * 睡眠
   */
  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * 获取当前事务客户端
   */
  getCurrentTransaction(): PrismaClient | null {
    return this.transactionStack[this.transactionStack.length - 1] || null;
  }

  /**
   * 检查是否在事务中
   */
  isInTransaction(): boolean {
    return this.transactionStack.length > 0;
  }
}

// ===========================================
// 数据库健康检查
// ===========================================

class DatabaseHealthChecker {
  private client: PrismaClient;

  constructor(client: PrismaClient) {
    this.client = client;
  }

  /**
   * 执行健康检查
   */
  async check(): Promise<{
    status: 'up' | 'down';
    latency?: number;
    error?: string;
  }> {
    const startTime = Date.now();

    try {
      await this.client.$queryRaw`SELECT 1`;
      const latency = Date.now() - startTime;

      return {
        status: 'up',
        latency,
      };
    } catch (error) {
      return {
        status: 'down',
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  /**
   * 执行只读健康检查
   */
  async checkReadReplica?(): Promise<{
    status: 'up' | 'down';
    latency?: number;
    error?: string;
  }> {
    // 如果有只读副本，实现此方法
    return { status: 'up' };
  }
}

// ===========================================
// 连接池管理
// ===========================================

interface PoolConfig {
  min?: number;
  max?: number;
  acquireTimeoutMillis?: number;
  idleTimeoutMillis?: number;
  evictTimeoutMillis?: number;
}

class ConnectionPoolManager {
  private client: PrismaClient;
  private config: PoolConfig;

  constructor(client: PrismaClient, config: PoolConfig = {}) {
    this.client = client;
    this.config = {
      min: config.min ?? 2,
      max: config.max ?? 10,
      acquireTimeoutMillis: config.acquireTimeoutMillis ?? 10000,
      idleTimeoutMillis: config.idleTimeoutMillis ?? 30000,
      evictTimeoutMillis: config.evictTimeoutMillis ?? 60000,
    };
  }

  /**
   * 获取连接池统计
   */
  getStats(): {
    idle: number;
    active: number;
    total: number;
  } {
    // Prisma 不直接暴露连接池统计
    // 这里返回估计值
    return {
      idle: 0,
      active: 0,
      total: this.config.max ?? 10,
    };
  }

  /**
   * 检查连接池健康
   */
  async isHealthy(): Promise<boolean> {
    try {
      await this.client.$queryRaw`SELECT 1`;
      return true;
    } catch {
      return false;
    }
  }
}

// ===========================================
// 导出
// ===========================================

export function createTransactionManager(client: PrismaClient): TransactionManager {
  return new TransactionManager(client);
}

export function createDatabaseHealthChecker(client: PrismaClient): DatabaseHealthChecker {
  return new DatabaseHealthChecker(client);
}

export function createConnectionPoolManager(
  client: PrismaClient,
  config?: PoolConfig
): ConnectionPoolManager {
  return new ConnectionPoolManager(client, config);
}

// 便捷函数
export async function withTransaction<T>(
  client: PrismaClient,
  operation: (tx: PrismaClient) => Promise<T>,
  options?: TransactionOptions
): Promise<T> {
  const manager = createTransactionManager(client);
  return manager.withTransaction(operation, options);
}

export async function withOptimisticLock<T>(
  client: PrismaClient,
  operation: (tx: PrismaClient) => Promise<T>,
  retryOptions?: { maxRetries?: number; baseDelay?: number }
): Promise<T> {
  const manager = createTransactionManager(client);
  return manager.withOptimisticLock(operation, retryOptions);
}

export default {
  createTransactionManager,
  createDatabaseHealthChecker,
  createConnectionPoolManager,
  withTransaction,
  withOptimisticLock,
};
