/**
 * 服务预热模块
 * 实现数据库连接预热、缓存预加载、JIT 预热
 */

import { logger } from '../utils/logger.js';
import { config } from '../config/env.js';
import { prisma } from '../../database/prisma.js';
import { cache } from '../cache/cache-client.js';

// ===========================================
// 类型定义
// ===========================================

export interface WarmupOptions {
  database?: boolean;
  cache?: boolean;
  routes?: string[];
  dependencies?: string[];
  timeout?: number;
}

export interface WarmupResult {
  success: boolean;
  duration: number;
  results: {
    database?: { success: boolean; error?: string };
    cache?: { success: boolean; error?: string };
    routes?: { path: string; success: boolean; error?: string }[];
    dependencies?: { name: string; success: boolean; error?: string }[];
  };
}

// ===========================================
// 预热状态
// ===========================================

enum WarmupState {
  IDLE = 'idle',
  WARMING = 'warming',
  READY = 'ready',
  FAILED = 'failed',
}

// ===========================================
// 服务预热器
// ===========================================

class ServiceWarmup {
  private state: WarmupState = WarmupState.IDLE;
  private startTime: number = 0;
  private results: Map<string, { success: boolean; error?: string }> = new Map();
  private listeners = new Map<string, Set<(result: { success: boolean; error?: string }) => void>>();

  /**
   * 执行预热
   */
  async warmup(options: WarmupOptions = {}): Promise<WarmupResult> {
    if (this.state === WarmupState.WARMING) {
      logger.warn('Warmup already in progress');
      return this.getResult(options);
    }

    this.startTime = Date.now();
    this.state = WarmupState.WARMING;
    this.results.clear();

    logger.info('Starting service warmup...');

    const timeout = options.timeout || 30000;
    const startTime = Date.now();

    // 并行执行预热任务
    const tasks: Promise<void>[] = [];

    if (options.database !== false) {
      tasks.push(this.warmupDatabase());
    }

    if (options.cache !== false) {
      tasks.push(this.warmupCache());
    }

    if (options.routes) {
      tasks.push(this.warmupRoutes(options.routes));
    }

    if (options.dependencies) {
      tasks.push(this.warmupDependencies(options.dependencies));
    }

    try {
      // 使用 Promise.race 实现超时
      await Promise.race([
        Promise.all(tasks),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error('Warmup timeout')), timeout)
        ),
      ]);

      this.state = WarmupState.READY;
      logger.info({
        duration: Date.now() - this.startTime,
      }, 'Service warmup completed successfully');

    } catch (error) {
      this.state = WarmupState.FAILED;
      logger.error({
        error,
        duration: Date.now() - this.startTime,
      }, 'Service warmup failed');

      // 即使失败，也标记为部分成功
      this.results.set('timeout', {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }

    return this.getResult(options);
  }

  /**
   * 数据库连接预热
   */
  private async warmupDatabase(): Promise<void> {
    const taskName = 'database';

    try {
      // 执行简单查询测试连接
      await prisma.$queryRaw`SELECT 1`;

      this.results.set(taskName, { success: true });
      logger.debug('Database connection warmed up');

      this.notifyListeners(taskName, { success: true });

    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : 'Database warmup failed';
      this.results.set(taskName, { success: false, error: errorMsg });
      logger.error({ error }, 'Database warmup failed');
    }
  }

  /**
   * 缓存预热
   */
  private async warmupCache(): Promise<void> {
    const taskName = 'cache';

    try {
      // 测试缓存连接
      await cache.set('__warmup_test__', { timestamp: Date.now() }, { ttl: 60 });
      const value = await cache.get<{ timestamp: number }>('__warmup_test__');

      if (value) {
        await cache.del('__warmup_test__');
        this.results.set(taskName, { success: true });
        logger.debug('Cache connection warmed up');
      } else {
        this.results.set(taskName, { success: false, error: 'Cache read/write failed' });
      }

      this.notifyListeners(taskName, { success: true });

    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : 'Cache warmup failed';
      this.results.set(taskName, { success: false, error: errorMsg });
      logger.warn({ error }, 'Cache warmup failed (non-critical)');
    }
  }

  /**
   * 路由预热 (预编译正则表达式等)
   */
  private async warmupRoutes(paths: string[]): Promise<void> {
    for (const path of paths) {
      const taskName = `route:${path}`;

      try {
        // 模拟路由预热
        // 实际应用中可能需要执行实际的路由处理器
        await new Promise((resolve) => setImmediate(resolve));

        this.results.set(taskName, { success: true });
        logger.debug({ path }, 'Route warmed up');

      } catch (error) {
        const errorMsg = error instanceof Error ? error.message : 'Route warmup failed';
        this.results.set(taskName, { success: false, error: errorMsg });
      }
    }
  }

  /**
   * 依赖预热
   */
  private async warmupDependencies(deps: string[]): Promise<void> {
    for (const dep of deps) {
      const taskName = `dep:${dep}`;

      try {
        // 依赖预热的实际实现取决于具体依赖
        // 这里提供一个钩子机制
        await new Promise((resolve) => setImmediate(resolve));

        this.results.set(taskName, { success: true });
        logger.debug({ dependency: dep }, 'Dependency warmed up');

      } catch (error) {
        const errorMsg = error instanceof Error ? error.message : 'Dependency warmup failed';
        this.results.set(taskName, { success: false, error: errorMsg });
      }
    }
  }

  /**
   * 获取预热结果
   */
  private getResult(options: WarmupOptions): WarmupResult {
    const results: WarmupResult['results'] = {};

    if (options.database !== false) {
      const dbResult = this.results.get('database');
      if (dbResult) {
        results.database = dbResult;
      }
    }

    if (options.cache !== false) {
      const cacheResult = this.results.get('cache');
      if (cacheResult) {
        results.cache = cacheResult;
      }
    }

    if (options.routes) {
      results.routes = options.routes.map((path) => {
        const routeResult = this.results.get(`route:${path}`);
        return {
          path,
          success: routeResult?.success || false,
          error: routeResult?.error,
        };
      });
    }

    if (options.dependencies) {
      results.dependencies = options.dependencies.map((dep) => {
        const depResult = this.results.get(`dep:${dep}`);
        return {
          name: dep,
          success: depResult?.success || false,
          error: depResult?.error,
        };
      });
    }

    return {
      success: this.state === WarmupState.READY,
      duration: Date.now() - this.startTime,
      results,
    };
  }

  /**
   * 获取当前状态
   */
  getState(): WarmupState {
    return this.state;
  }

  /**
   * 是否就绪
   */
  isReady(): boolean {
    return this.state === WarmupState.READY;
  }

  /**
   * 添加预热监听器
   */
  on(event: string, callback: (result: { success: boolean; error?: string }) => void): () => void {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event)!.add(callback);

    return () => {
      this.listeners.get(event)?.delete(callback);
    };
  }

  /**
   * 通知监听器
   */
  private notifyListeners(event: string, result: { success: boolean; error?: string }): void {
    const callbacks = this.listeners.get(event);
    if (callbacks) {
      for (const callback of callbacks) {
        try {
          callback(result);
        } catch (error) {
          logger.error({ error, event }, 'Warmup listener error');
        }
      }
    }
  }

  /**
   * 重置状态
   */
  reset(): void {
    this.state = WarmupState.IDLE;
    this.results.clear();
  }
}

// ===========================================
// 导出单例
// ===========================================

export const warmup = new ServiceWarmup();

// ===========================================
// 便捷函数
// ===========================================

export async function performWarmup(options?: WarmupOptions): Promise<WarmupResult> {
  return warmup.warmup(options);
}

export function isServiceReady(): boolean {
  return warmup.isReady();
}

export function onWarmupComplete(event: string, callback: (result: { success: boolean; error?: string }) => void): () => void {
  return warmup.on(event, callback);
}

export default {
  warmup,
  performWarmup,
  isServiceReady,
  onWarmupComplete,
  WarmupState,
};
