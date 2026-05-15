import { Request, Response, NextFunction } from 'express';
import { prisma } from '../../shared/database/prisma.js';
import { config } from '../../shared/config/env.js';
import { logger } from '../../shared/core/utils/logger.js';
import { cache } from '../cache/cache-client.js';
import { backpressureHandler } from '../backpressure/backpressure.js';

// ===========================================
// 健康检查响应类型
// ===========================================

interface HealthStatus {
  status: 'healthy' | 'degraded' | 'unhealthy';
  timestamp: string;
  uptime: number;
  version: string;
  environment: string;
  score?: number;
}

interface ComponentHealth {
  name: string;
  status: 'up' | 'down' | 'degraded';
  latency?: number;
  message?: string;
  weight: number;
}

interface DependencyHealth {
  name: string;
  url?: string;
  status: 'up' | 'down' | 'degraded' | 'unknown';
  latency?: number;
  message?: string;
}

export interface DetailedHealth {
  health: HealthStatus;
  components: ComponentHealth[];
  dependencies: DependencyHealth[];
  checks: {
    database: boolean;
    redis: boolean;
    memory: boolean;
    eventLoop: boolean;
  };
  metrics: {
    memory: {
      rss: number;
      heapUsed: number;
      heapTotal: number;
      heapUsagePercent: number;
    };
    eventLoopLag: number;
    backpressure: {
      activeRequests: number;
      queuedRequests: number;
      state: string;
    };
    cpu: {
      usage: number;
    };
  };
}

// ===========================================
// 依赖服务注册表
// ===========================================

interface ExternalServiceConfig {
  name: string;
  url: string;
  timeout?: number;
  critical?: boolean;
}

const externalServices: ExternalServiceConfig[] = [
  // 可以添加外部依赖，如：
  // { name: 'payment-api', url: 'https://api.payment.example.com/health', timeout: 5000, critical: false },
];

// ===========================================
// 健康评分计算
// ===========================================

function calculateHealthScore(components: ComponentHealth[], dependencies: DependencyHealth[]): number {
  let totalWeight = 0;
  let weightedScore = 0;

  // 计算组件分数
  for (const component of components) {
    const weight = component.weight;
    let score = 0;

    switch (component.status) {
      case 'up':
        score = 1;
        break;
      case 'degraded':
        score = 0.5;
        break;
      case 'down':
        score = 0;
        break;
    }

    totalWeight += weight;
    weightedScore += score * weight;
  }

  // 关键依赖必须为 up
  for (const dep of dependencies) {
    if (dep.status === 'down') {
      const service = externalServices.find(s => s.name === dep.name);
      if (service?.critical) {
        return 0; // 关键服务 down，直接返回 0
      }
    }
  }

  return totalWeight > 0 ? Math.round((weightedScore / totalWeight) * 100) : 100;
}

// ===========================================
// 详细健康检查端点 (增强版)
// ===========================================
export async function detailedHealthCheck(): Promise<DetailedHealth> {
  const startTime = Date.now();
  const components: ComponentHealth[] = [];
  const dependencies: DependencyHealth[] = [];
  let overallStatus: 'healthy' | 'degraded' | 'unhealthy' = 'healthy';

  // -----------------------------------------
  // 1. 数据库健康检查
  // -----------------------------------------
  try {
    const dbStart = Date.now();
    await prisma.$queryRaw`SELECT 1`;
    components.push({
      name: 'database',
      status: 'up',
      latency: Date.now() - dbStart,
      message: 'MySQL connected',
      weight: 30,
    });
  } catch (error) {
    overallStatus = 'unhealthy';
    components.push({
      name: 'database',
      status: 'down',
      message: error instanceof Error ? error.message : 'Database connection failed',
      weight: 30,
    });
  }

  // -----------------------------------------
  // 2. Redis 健康检查
  // -----------------------------------------
  let redisStatus = false;
  if (config.redis.enabled && config.redis.url) {
    try {
      const redisStart = Date.now();
      await cache.set('__health_check__', { timestamp: Date.now() }, { ttl: 10 });
      await cache.get<{ timestamp: number }>('__health_check__');
      await cache.del('__health_check__');

      components.push({
        name: 'redis',
        status: 'up',
        latency: Date.now() - redisStart,
        message: 'Redis connected',
        weight: 15,
      });
      redisStatus = true;
    } catch (error) {
      overallStatus = 'degraded';
      components.push({
        name: 'redis',
        status: 'degraded',
        message: 'Redis unavailable - caching disabled',
        weight: 15,
      });
    }
  } else {
    components.push({
      name: 'redis',
      status: 'up',
      message: 'Redis not configured (optional)',
      weight: 15,
    });
  }

  // -----------------------------------------
  // 3. 内存使用检查
  // -----------------------------------------
  const memUsage = process.memoryUsage();
  const memUsageMB = {
    rss: Math.round(memUsage.rss / 1024 / 1024),
    heapUsed: Math.round(memUsage.heapUsed / 1024 / 1024),
    heapTotal: Math.round(memUsage.heapTotal / 1024 / 1024),
    external: Math.round(memUsage.external / 1024 / 1024),
  };
  const heapUsagePercent = (memUsage.heapUsed / memUsage.heapTotal) * 100;

  if (heapUsagePercent > 90) {
    overallStatus = 'degraded';
  }

  components.push({
    name: 'memory',
    status: heapUsagePercent > 90 ? 'down' : heapUsagePercent > 80 ? 'degraded' : 'up',
    message: `Heap: ${memUsageMB.heapUsed}MB / ${memUsageMB.heapTotal}MB (${heapUsagePercent.toFixed(1)}%)`,
    weight: 15,
  });

  // -----------------------------------------
  // 4. 事件循环延迟检查
  // -----------------------------------------
  const eventLoopLag = await checkEventLoopLag();
  if (eventLoopLag > 100) {
    overallStatus = 'degraded';
  }
  components.push({
    name: 'event_loop',
    status: eventLoopLag > 500 ? 'down' : eventLoopLag > 100 ? 'degraded' : 'up',
    message: `Lag: ${eventLoopLag}ms`,
    weight: 10,
  });

  // -----------------------------------------
  // 5. 背压检查
  // -----------------------------------------
  const backpressure = backpressureHandler.getStats();
  const backpressureStatus = backpressure.activeRequests > 80 ? 'degraded' : 'up';
  if (backpressure.activeRequests > 100) {
    overallStatus = 'degraded';
  }
  components.push({
    name: 'backpressure',
    status: backpressureStatus,
    message: `Active: ${backpressure.activeRequests}, Queued: ${backpressure.queuedRequests}`,
    weight: 10,
  });

  // -----------------------------------------
  // 6. 外部依赖检查
  // -----------------------------------------
  for (const service of externalServices) {
    try {
      const depStart = Date.now();
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), service.timeout || 5000);

      // 简化的健康检查
      // 实际应用中应该发起实际的 HTTP 请求
      dependencies.push({
        name: service.name,
        url: service.url,
        status: 'up',
        latency: Date.now() - depStart,
        message: 'Service available',
      });

      clearTimeout(timeoutId);
    } catch (error) {
      dependencies.push({
        name: service.name,
        url: service.url,
        status: service.critical ? 'down' : 'degraded',
        message: error instanceof Error ? error.message : 'Service unavailable',
      });

      if (service.critical) {
        overallStatus = 'unhealthy';
      }
    }
  }

  // -----------------------------------------
  // 计算健康评分
  // -----------------------------------------
  const score = calculateHealthScore(components, dependencies);

  if (overallStatus === 'healthy' && score < 80) {
    overallStatus = 'degraded';
  }
  if (overallStatus === 'degraded' && score < 50) {
    overallStatus = 'unhealthy';
  }

  return {
    health: {
      status: overallStatus,
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      version: process.env.npm_package_version || '1.0.0',
      environment: config.app.env,
      score,
    },
    components,
    dependencies,
    checks: {
      database: components.find(c => c.name === 'database')?.status === 'up',
      redis: redisStatus,
      memory: heapUsagePercent < 80,
      eventLoop: eventLoopLag < 100,
    },
    metrics: {
      memory: {
        rss: memUsageMB.rss,
        heapUsed: memUsageMB.heapUsed,
        heapTotal: memUsageMB.heapTotal,
        heapUsagePercent,
      },
      eventLoopLag,
      backpressure: {
        activeRequests: backpressure.activeRequests,
        queuedRequests: backpressure.queuedRequests,
        state: backpressureHandler.getState(),
      },
      cpu: {
        usage: 0, // 需要实际测量
      },
    },
  };
}

// ===========================================
// 事件循环延迟检测
// ===========================================
function checkEventLoopLag(): Promise<number> {
  return new Promise((resolve) => {
    const start = Date.now();
    setTimeout(() => {
      resolve(Date.now() - start - 0);
    }, 0);
  });
}

// ===========================================
// 快速 ping 端点 (极轻量)
// ===========================================
export function pingHandler(_req: Request, res: Response): void {
  res.status(200).send('pong');
}

// ===========================================
// 就绪探针 (用于 K8s)
// ===========================================
export async function readinessHandler(req: Request, res: Response): Promise<void> {
  try {
    // 检查数据库连接
    await prisma.$queryRaw`SELECT 1`;
    
    res.status(200).json({
      ready: true,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    logger.error({ error }, 'Readiness check failed');
    res.status(503).json({
      ready: false,
      timestamp: new Date().toISOString(),
    });
  }
}

// ===========================================
// 存活探针 (用于 K8s)
// ===========================================
export function livenessHandler(req: Request, res: Response): void {
  res.status(200).json({
    alive: true,
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
  });
}
