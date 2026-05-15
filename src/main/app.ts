import express, { Application } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import cookieParser from 'cookie-parser';

import { config } from './shared/config/env.js';
import { logger } from './shared/core/utils/logger.js';
import {
  requestIdMiddleware,
  errorHandler,
  notFoundHandler,
} from './shared/core/errors/error-handler.js';
import { apiLimiter } from './shared/core/middleware/rate-limiter.js';
import { initResponseExtensions } from './shared/core/response/api-response.js';
import { prisma, pingDatabase } from './shared/database/prisma.js';
import {
  detailedHealthCheck,
  pingHandler,
  readinessHandler,
  livenessHandler,
} from './shared/core/health/health-check.js';
import { asyncHandler } from './shared/core/errors/error-handler.js';
import { setupSwagger } from './shared/core/docs/swagger.js';
import { startCacheCleanup, stopCacheCleanup } from './shared/core/cache/cache-client.js';
import { cache } from './shared/core/cache/cache-client.js';
import { setupGracefulShutdown, drainingMiddleware } from './shared/core/graceful-shutdown/shutdown.js';
import { globalContainer } from './shared/core/di/container.js';

// 路由
import userRoutes from './modules/users/users.router.js';
import authRoutes from './modules/auth/auth.router.js';

/**
 * 创建 Express 应用
 */
export async function createApp(): Promise<Application> {
  const app = express();

  // ===========================================
  // 安全中间件
  // ===========================================

  // Helmet - 安全响应头
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          scriptSrc: ["'self'"],
          imgSrc: ["'self'", 'data:', 'https:'],
        },
      },
      crossOriginEmbedderPolicy: false,
    })
  );

  // CORS - 跨域资源共享
  app.use(
    cors({
      origin: config.security.corsOrigin,
      credentials: config.security.corsCredentials,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'X-Request-ID',
        'X-API-Key',
        'Accept-Language',
      ],
      exposedHeaders: ['X-Request-ID', 'X-RateLimit-Limit', 'X-RateLimit-Remaining', 'Retry-After'],
      maxAge: 86400, // 24 hours
    })
  );

  // ===========================================
  // 请求处理中间件
  // ===========================================

  // 压缩响应 (级别 6 - 平衡压缩率和速度)
  app.use(compression({ level: 6 }));

  // 解析请求体
  app.use(express.json({ limit: config.request.bodyLimit }));
  app.use(express.urlencoded({ extended: true, limit: config.request.bodyLimit }));

  // Cookie 解析
  app.use(cookieParser());

  // 请求 ID
  app.use(requestIdMiddleware);

  // 关闭状态检查中间件 (在关闭期间返回 503)
  app.use(drainingMiddleware);

  // 开发环境请求日志
  if (config.app.isDev) {
    app.use((req, _res, next) => {
      logger.info(
        { requestId: req.requestId, method: req.method, url: req.url },
        'Incoming request'
      );
      next();
    });
  }

  // ===========================================
  // 健康检查端点 (跳过限流)
  // ===========================================

  // 简单 Ping
  app.get('/ping', pingHandler);

  // 基础健康检查
  app.get('/health', (_req, res) => {
    res.json({
      success: true,
      data: {
        status: 'healthy',
        timestamp: new Date().toISOString(),
        uptime: process.uptime(),
        version: process.env.npm_package_version || '1.0.0',
      },
    });
  });

  // 详细健康检查
  app.get('/health/detailed', asyncHandler(async (_req, res) => {
    const health = await detailedHealthCheck();
    const statusCode = health.health.status === 'healthy' ? 200 : 
                        health.health.status === 'degraded' ? 200 : 503;
    res.status(statusCode).json({ success: true, data: health });
  }));

  // Kubernetes 就绪探针
  app.get('/ready', readinessHandler);

  // Kubernetes 存活探针
  app.get('/live', livenessHandler);

  // ===========================================
  // API 路由
  // ===========================================

  // API 限流
  app.use(config.app.apiPrefix, apiLimiter);

  // 路由注册
  app.use(`${config.app.apiPrefix}/users`, userRoutes);
  app.use(`${config.app.apiPrefix}/auth`, authRoutes);

  // ===========================================
  // Swagger API 文档 (开发环境)
  // ===========================================
  if (config.app.isDev) {
    setupSwagger(app);
  }

  // ===========================================
  // 错误处理
  // ===========================================

  // 404 处理
  app.use(notFoundHandler);

  // 全局错误处理
  app.use(errorHandler);

  // 初始化响应扩展
  initResponseExtensions();

  return app;
}

/**
 * 启动服务器
 */
export async function bootstrap(): Promise<void> {
  try {
    // 检查数据库连接
    const dbHealthy = await pingDatabase();
    if (!dbHealthy) {
      logger.error('Database connection failed');
      process.exit(1);
    }
    logger.info('Database connected');

    // 初始化 Redis 缓存
    await cache.connect();
    
    // 启动缓存清理定时器
    startCacheCleanup(60000); // 每分钟清理一次

    // 创建应用
    const app = await createApp();

    // 启动服务器
    const server = app.listen(config.app.port, () => {
      const docsUrl = config.app.isDev ? `\n║  Docs:      http://localhost:${config.app.port}/api/docs` : '';
      
      logger.info(`
╔═══════════════════════════════════════════════════════════╗
║  🚀 ${config.app.name.padEnd(48)}║
║                                                           ║
║  Environment: ${config.app.env.padEnd(42)}║
║  Port:        ${String(config.app.port).padEnd(42)}║
║  API:         http://localhost:${config.app.port}${config.app.apiPrefix.padEnd(27)}║
║  Health:      http://localhost:${config.app.port}/health${''.padEnd(21)}║
║  Ready:       http://localhost:${config.app.port}/ready${''.padEnd(22)}║
║  Live:        http://localhost:${config.app.port}/live${''.padEnd(23)}${docsUrl}
╚═══════════════════════════════════════════════════════════╝
      `);
    });

    // ===========================================
    // 优雅关机 (增强版)
    // ===========================================

    setupGracefulShutdown({
      server,
      timeout: 30000,
      onBeforeShutdown: async () => {
        logger.info('Preparing for shutdown...');
        // 可以在这里发送通知等
      },
      onShutdown: async () => {
        logger.info('Cleaning up resources...');
        stopCacheCleanup();
      },
      verbose: true,
      onError: (error) => {
        logger.fatal({ error }, 'Fatal error during shutdown');
      },
    });

    // 旧版关闭处理 (保留作为后备)
    const gracefulShutdown = async (signal: string): Promise<void> => {
      logger.info({ signal }, 'Graceful shutdown initiated');

      // 停止接受新连接
      server.close(async () => {
        logger.info('HTTP server closed');

        try {
          // 清理缓存
          stopCacheCleanup();
          await cache.disconnect();
          logger.info('Cache cleanup completed');

          // 断开数据库
          await prisma.$disconnect();
          logger.info('Database connection closed');
          
          logger.info('Graceful shutdown completed');
          process.exit(0);
        } catch (error) {
          logger.error({ error }, 'Error during shutdown');
          process.exit(1);
        }
      });

      // 超时强制退出
      setTimeout(() => {
        logger.error('Forced shutdown after timeout');
        process.exit(1);
      }, 10000);
    };

    process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
    process.on('SIGINT', () => gracefulShutdown('SIGINT'));

    process.on('uncaughtException', (error) => {
      logger.fatal({ error }, 'Uncaught exception');
      gracefulShutdown('uncaughtException');
    });

    process.on('unhandledRejection', (reason, promise) => {
      logger.error({ reason, promise }, 'Unhandled rejection');
    });

  } catch (error) {
    logger.fatal({ error }, 'Failed to start server');
    process.exit(1);
  }
}
