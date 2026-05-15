/**
 * 优雅关机 (Graceful Shutdown)
 * 确保服务平滑关闭，不丢失请求
 * 基于 Node.js 生产级最佳实践
 */

import { Server } from 'http';
import { Logger } from 'pino';
import { logger } from '../utils/logger.js';

// ===========================================
// 类型定义
// ===========================================

export interface GracefulShutdownOptions {
  /**
   * 服务实例
   */
  server: Server;
  
  /**
   * 关闭超时时间 (ms)
   * 超过此时间将强制退出
   */
  timeout?: number;
  
  /**
   * 关闭前的回调
   */
  onBeforeShutdown?: () => Promise<void>;
  
  /**
   * 关闭时的回调
   */
  onShutdown?: () => Promise<void>;
  
  /**
   * 是否记录详细日志
   */
  verbose?: boolean;
  
  /**
   * 自定义错误处理器
   */
  onError?: (error: Error) => void;
}

export interface ShutdownState {
  isShuttingDown: boolean;
  startTime?: number;
  receivedSignals: string[];
}

// ===========================================
// 连接管理
// ===========================================

class ConnectionTracker {
  private connections = new Set<import('net').Socket>();
  private server: Server;

  constructor(server: Server) {
    this.server = server;
    this.track();
  }

  /**
   * 开始追踪连接
   */
  private track(): void {
    this.server.on('connection', (socket) => {
      this.connections.add(socket);
      socket.on('close', () => {
        this.connections.delete(socket);
      });
    });

    this.server.on('request', (_req, res) => {
      res.on('finish', () => {
        // 定期检查并清理空闲连接
        this.cleanupIdleConnections();
      });
    });
  }

  /**
   * 关闭所有活跃连接
   */
  closeConnections(): Promise<void> {
    return new Promise((resolve) => {
      const sockets = Array.from(this.connections);
      
      if (sockets.length === 0) {
        resolve();
        return;
      }

      let closed = 0;
      const total = sockets.length;

      for (const socket of sockets) {
        socket.destroy((err) => {
          closed++;
          if (err) {
            logger.debug({ error: err }, 'Error destroying socket');
          }
          if (closed >= total) {
            this.connections.clear();
            resolve();
          }
        });
      }
    });
  }

  /**
   * 清理空闲连接
   */
  private cleanupIdleConnections(): void {
    const now = Date.now();
    const IDLE_TIMEOUT = 60000; // 60秒

    for (const socket of this.connections) {
      // 如果连接空闲超过60秒，标记为待关闭
      if (socket.bytesRead === 0 && socket.bytesWritten === 0) {
        const idleTime = now - (socket as any)._idleStartTime;
        if (idleTime > IDLE_TIMEOUT) {
          socket.destroy();
          this.connections.delete(socket);
        }
      }
    }
  }

  /**
   * 获取活跃连接数
   */
  getActiveConnections(): number {
    return this.connections.size;
  }
}

// ===========================================
// 健康检查扩展
// ===========================================

class ShutdownHealthCheck {
  private isShuttingDown = false;

  /**
   * 设置为正在关闭状态
   */
  setShuttingDown(): void {
    this.isShuttingDown = true;
  }

  /**
   * 检查是否正在关闭
   */
  isDraining(): boolean {
    return this.isShuttingDown;
  }

  /**
   * 获取关闭状态信息
   */
  getStatus(): { status: string; draining: boolean } {
    return {
      status: this.isShuttingDown ? 'draining' : 'healthy',
      draining: this.isShuttingDown,
    };
  }
}

// ===========================================
// 优雅关机管理器
// ===========================================

class GracefulShutdownManager {
  private state: ShutdownState = {
    isShuttingDown: false,
    receivedSignals: [],
  };
  
  private connectionTracker?: ConnectionTracker;
  private healthCheck = new ShutdownHealthCheck();
  private shutdownPromise?: Promise<void>;
  private timers: NodeJS.Timeout[] = [];

  /**
   * 启动优雅关机
   */
  start(options: GracefulShutdownOptions): void {
    const {
      server,
      timeout = 30000,
      onBeforeShutdown,
      onShutdown,
      verbose = true,
      onError,
    } = options;

    this.connectionTracker = new ConnectionTracker(server);

    // 信号处理器
    const signals: NodeJS.Signals[] = ['SIGTERM', 'SIGINT', 'SIGUSR2'];

    for (const signal of signals) {
      process.on(signal, async () => {
        await this.handleSignal(signal, {
          server,
          timeout,
          onBeforeShutdown,
          onShutdown,
          verbose,
        });
      });
    }

    // 未捕获异常
    process.on('uncaughtException', (error) => {
      if (onError) {
        onError(error);
      }
      logger.error({ error }, 'Uncaught exception, forcing shutdown');
      process.exit(1);
    });

    // 未处理的 Promise 拒绝
    process.on('unhandledRejection', (reason) => {
      logger.error({ reason }, 'Unhandled promise rejection');
    });

    if (verbose) {
      this.logShutdownInstructions();
    }
  }

  /**
   * 处理关闭信号
   */
  private async handleSignal(
    signal: string,
    options: GracefulShutdownOptions
  ): Promise<void> {
    if (this.state.isShuttingDown) {
      logger.info({ signal, state: this.state }, 'Already shutting down, ignoring signal');
      return;
    }

    this.state.isShuttingDown = true;
    this.state.startTime = Date.now();
    this.state.receivedSignals.push(signal);
    this.healthCheck.setShuttingDown();

    logger.info({ signal }, 'Received shutdown signal, starting graceful shutdown');

    try {
      // 等待现有的关闭操作完成
      if (this.shutdownPromise) {
        await this.shutdownPromise;
        return;
      }

      this.shutdownPromise = this.performShutdown(options);
      await this.shutdownPromise;
    } catch (error) {
      logger.error({ error }, 'Error during shutdown');
      process.exit(1);
    }
  }

  /**
   * 执行关闭流程
   */
  private async performShutdown(options: GracefulShutdownOptions): Promise<void> {
    const { server, timeout, onBeforeShutdown, onShutdown, verbose } = options;
    const startTime = Date.now();

    try {
      // 阶段 1: 通知开始关闭
      if (verbose) logger.info('Phase 1: Preparing for shutdown...');
      
      if (onBeforeShutdown) {
        await onBeforeShutdown();
      }

      // 阶段 2: 停止接收新连接
      if (verbose) logger.info('Phase 2: Stopping new connections...');
      
      await new Promise<void>((resolve) => {
        server.close(() => {
          if (verbose) logger.info('HTTP server closed');
          resolve();
        });
      });

      // 阶段 3: 等待现有请求完成
      if (verbose) {
        const activeConnections = this.connectionTracker?.getActiveConnections() || 0;
        logger.info({ activeConnections }, 'Phase 3: Waiting for in-flight requests...');
      }

      // 设置强制退出超时
      const forceExitTimer = setTimeout(() => {
        logger.warn({ elapsed: Date.now() - startTime }, 'Shutdown timeout exceeded, forcing exit');
        process.exit(1);
      }, timeout);

      this.timers.push(forceExitTimer);

      // 等待连接关闭
      await this.waitForConnections();

      // 阶段 4: 清理资源
      if (verbose) logger.info('Phase 4: Cleaning up resources...');
      
      if (onShutdown) {
        await onShutdown();
      }

      // 阶段 5: 关闭数据库连接
      if (verbose) logger.info('Phase 5: Closing database connections...');
      await this.closeDatabaseConnections();

      // 阶段 6: 关闭 Redis 连接
      if (verbose) logger.info('Phase 6: Closing Redis connections...');
      await this.closeRedisConnections();

      // 清理定时器
      for (const timer of this.timers) {
        clearTimeout(timer);
      }

      const totalTime = Date.now() - startTime;
      logger.info({ totalTime }, 'Graceful shutdown completed');

      process.exit(0);
    } catch (error) {
      logger.error({ error }, 'Error during graceful shutdown');
      process.exit(1);
    }
  }

  /**
   * 等待连接关闭
   */
  private async waitForConnections(): Promise<void> {
    const MAX_WAIT = 10000; // 最大等待 10 秒
    const CHECK_INTERVAL = 100;
    const startTime = Date.now();

    while (true) {
      const activeConnections = this.connectionTracker?.getActiveConnections() || 0;
      
      if (activeConnections === 0) {
        break;
      }

      if (Date.now() - startTime > MAX_WAIT) {
        logger.warn({ activeConnections, waited: MAX_WAIT }, 'Timeout waiting for connections');
        break;
      }

      await new Promise((resolve) => setTimeout(resolve, CHECK_INTERVAL));
    }

    // 最后清理
    if (this.connectionTracker) {
      await this.connectionTracker.closeConnections();
    }
  }

  /**
   * 关闭数据库连接
   */
  private async closeDatabaseConnections(): Promise<void> {
    try {
      // 尝试导入并关闭 Prisma 连接
      const { prisma } = await import('../../database/prisma.js');
      if (prisma && typeof prisma.$disconnect === 'function') {
        await prisma.$disconnect();
        logger.debug('Prisma connections closed');
      }
    } catch (error) {
      logger.debug({ error }, 'Error closing Prisma connections');
    }
  }

  /**
   * 关闭 Redis 连接
   */
  private async closeRedisConnections(): Promise<void> {
    try {
      const { cache } = await import('../cache/cache-client.js');
      if (cache && typeof cache.disconnect === 'function') {
        await cache.disconnect();
        logger.debug('Redis connections closed');
      }
    } catch (error) {
      logger.debug({ error }, 'Error closing Redis connections');
    }
  }

  /**
   * 获取关闭状态
   */
  getState(): ShutdownState {
    return { ...this.state };
  }

  /**
   * 检查是否正在关闭
   */
  isShuttingDown(): boolean {
    return this.state.isShuttingDown;
  }

  /**
   * 获取健康检查
   */
  getHealthCheck(): ShutdownHealthCheck {
    return this.healthCheck;
  }

  /**
   * 记录关闭说明
   */
  private logShutdownInstructions(): void {
    logger.info(`
┌─────────────────────────────────────────────────────────┐
│  Graceful Shutdown Handler                              │
├─────────────────────────────────────────────────────────┤
│  Supported signals: SIGTERM, SIGINT, SIGUSR2            │
│  Default timeout: 30 seconds                            │
│                                                          │
│  Shutdown sequence:                                     │
│  1. Stop accepting new connections                      │
│  2. Wait for in-flight requests to complete            │
│  3. Close database connections                         │
│  4. Close Redis connections                            │
│  5. Exit process                                        │
└─────────────────────────────────────────────────────────┘
    `);
  }
}

// ===========================================
// 导出单例
// ===========================================

export const gracefulShutdown = new GracefulShutdownManager();

// ===========================================
// 便捷函数
// ===========================================

/**
 * 创建并启动优雅关机
 */
export function setupGracefulShutdown(options: GracefulShutdownOptions): void {
  gracefulShutdown.start(options);
}

/**
 * 获取关闭状态
 */
export function getShutdownState(): ShutdownState {
  return gracefulShutdown.getState();
}

/**
 * 检查是否正在关闭
 */
export function isShuttingDown(): boolean {
  return gracefulShutdown.isShuttingDown();
}

// ===========================================
// Express 中间件 - 关闭状态检查
// ===========================================

import { Request, Response, NextFunction } from 'express';

/**
 * 关闭状态检查中间件
 * 在关闭期间返回 503 Service Unavailable
 */
export function drainingMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const healthCheck = gracefulShutdown.getHealthCheck();
  
  if (healthCheck.isDraining()) {
    res.status(503).json({
      success: false,
      error: {
        code: 'SERVICE_UNAVAILABLE',
        message: 'Service is shutting down, please retry later',
      },
      meta: {
        timestamp: new Date().toISOString(),
      },
    });
    return;
  }

  next();
}

export default {
  gracefulShutdown,
  setupGracefulShutdown,
  getShutdownState,
  isShuttingDown,
  drainingMiddleware,
};
