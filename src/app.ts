import express, { Application } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';

import { config } from '@/config/env';
import { loggerMiddleware } from '@/common/middlewares/logger.middleware';
import { errorMiddleware, notFoundMiddleware } from '@/common/middlewares/error.middleware';
import { apiLimiter } from '@/common/middlewares/rateLimit.middleware';
import routes from '@/routes';

/**
 * 创建 Express 应用
 */
export function createApp(): Application {
  const app = express();

  // ===========================================
  // 安全中间件
  // ===========================================
  
  // Helmet - 安全响应头
  app.use(helmet());

  // CORS - 跨域资源共享
  app.use(cors({
    origin: config.cors.origin,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-ID'],
  }));

  // ===========================================
  // 请求处理中间件
  // ===========================================

  // 压缩响应
  app.use(compression());

  // 解析 JSON
  app.use(express.json({ limit: '10mb' }));

  // 解析 URL 编码
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));

  // 请求日志
  app.use(loggerMiddleware);

  // ===========================================
  // API 路由
  // ===========================================

  // 速率限制 (应用于所有 API 路由)
  app.use(config.apiPrefix, apiLimiter);

  // 路由
  app.use(config.apiPrefix, routes);

  // ===========================================
  // 错误处理
  // ===========================================

  // 404 处理
  app.use(notFoundMiddleware);

  // 全局错误处理
  app.use(errorMiddleware);

  return app;
}

export default createApp;
