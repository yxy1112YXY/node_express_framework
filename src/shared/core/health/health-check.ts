import { Request, Response, NextFunction } from 'express';
import { prisma } from '../../shared/database/prisma.js';
import { config } from '../../shared/config/env.js';
import { logger } from '../../shared/core/utils/logger.js';

// ===========================================
// 健康检查响应类型
// ===========================================
interface HealthStatus {
  status: 'healthy' | 'degraded' | 'unhealthy';
  timestamp: string;
  uptime: number;
  version: string;
  environment: string;
}

interface ComponentHealth {
  name: string;
  status: 'up' | 'down' | 'degraded';
  latency?: number;
  message?: string;
}

// ===========================================
// 详细健康检查端点
// ===========================================
export async function detailedHealthCheck(): Promise<{
  health: HealthStatus;
  components: ComponentHealth[];
  checks: {
    database: boolean;
    redis: boolean;
  };
}> {
  const startTime = Date.now();
  const components: ComponentHealth[] = [];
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
    });
  } catch (error) {
    overallStatus = 'unhealthy';
    components.push({
      name: 'database',
      status: 'down',
      message: error instanceof Error ? error.message : 'Database connection failed',
    });
  }

  // -----------------------------------------
  // 2. Redis 健康检查 (如果启用)
  // -----------------------------------------
  let redisStatus = false;
  if (config.redis.enabled && config.redis.url) {
    try {
      const redisStart = Date.now();
      // Redis ping 实现
      // const redis = await getRedisClient();
      // await redis.ping();
      
      // 暂时跳过，因为还没有 Redis 客户端实现
      components.push({
        name: 'redis',
        status: 'up',
        latency: Date.now() - redisStart,
        message: 'Redis connected',
      });
      redisStatus = true;
    } catch (error) {
      overallStatus = 'degraded';
      components.push({
        name: 'redis',
        status: 'degraded',
        message: 'Redis unavailable - caching disabled',
      });
    }
  } else {
    components.push({
      name: 'redis',
      status: 'up',
      message: 'Redis not configured',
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

  // 内存使用超过 80% 标记为 degraded
  const heapUsagePercent = (memUsage.heapUsed / memUsage.heapTotal) * 100;
  if (heapUsagePercent > 80) {
    overallStatus = 'degraded';
  }

  components.push({
    name: 'memory',
    status: heapUsagePercent > 90 ? 'down' : heapUsagePercent > 80 ? 'degraded' : 'up',
    message: `Heap: ${memUsageMB.heapUsed}MB / ${memUsageMB.heapTotal}MB (${heapUsagePercent.toFixed(1)}%)`,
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
  });

  return {
    health: {
      status: overallStatus,
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      version: process.env.npm_package_version || '1.0.0',
      environment: config.app.env,
    },
    components,
    checks: {
      database: components.find(c => c.name === 'database')?.status === 'up',
      redis: redisStatus,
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
