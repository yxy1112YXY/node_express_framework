import 'dotenv/config';
import swaggerJsdoc from 'swagger-jsdoc';
import swaggerUi from 'swagger-ui-express';
import { Express } from 'express';
import { config } from '../../shared/config/env.js';
import userRoutes from '../../modules/users/users.router.js';
import { asyncHandler } from '../../shared/core/errors/error-handler.js';
import { getCacheStats } from '../../shared/core/cache/cache-client.js';
import { prisma } from '../../shared/database/prisma.js';

// ===========================================
// Swagger 配置
// ===========================================
const options: swaggerJsdoc.Options = {
  definition: {
    openapi: '3.0.3',
    info: {
      title: 'Express Enterprise API',
      version: '1.0.0',
      description: `
企业级 Node.js 后端框架 API 文档

## 特性
- ✅ Clean Architecture + DDD 架构
- ✅ JWT 认证 + Refresh Token
- ✅ 统一错误处理
- ✅ 请求限流
- ✅ Redis 缓存支持
- ✅ API 版本控制

## 认证
所有需要认证的接口请在 Header 中添加:
\`\`\`
Authorization: Bearer <access_token>
\`\`\`
      `,
      contact: {
        name: 'API Support',
        email: 'support@example.com',
      },
      license: {
        name: 'MIT',
        url: 'https://opensource.org/licenses/MIT',
      },
    },
    servers: [
      {
        url: `http://localhost:${config.app.port}`,
        description: 'Development Server',
      },
      {
        url: 'https://api.example.com',
        description: 'Production Server',
      },
    ],
    tags: [
      {
        name: 'Health',
        description: '健康检查接口',
      },
      {
        name: 'Users',
        description: '用户管理接口',
      },
      {
        name: 'Auth',
        description: '认证授权接口',
      },
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: '输入你的 JWT Token',
        },
      },
      schemas: {
        // 通用响应
        ApiResponse: {
          type: 'object',
          properties: {
            success: { type: 'boolean', example: true },
            data: { type: 'object', description: '响应数据' },
          },
        },
        ErrorResponse: {
          type: 'object',
          properties: {
            success: { type: 'boolean', example: false },
            error: {
              type: 'object',
              properties: {
                code: { type: 'string', example: 'VALIDATION_ERROR' },
                message: { type: 'string', example: '数据验证失败' },
                requestId: { type: 'string' },
              },
            },
          },
        },
        // 用户相关
        User: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'cuid' },
            email: { type: 'string', format: 'email' },
            username: { type: 'string' },
            name: { type: 'string' },
            avatar: { type: 'string' },
            role: { type: 'string', enum: ['USER', 'ADMIN', 'SUPER_ADMIN'] },
            status: { type: 'string', enum: ['ACTIVE', 'INACTIVE', 'BANNED', 'PENDING'] },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
          },
        },
        Pagination: {
          type: 'object',
          properties: {
            page: { type: 'integer', example: 1 },
            limit: { type: 'integer', example: 20 },
            total: { type: 'integer', example: 100 },
            totalPages: { type: 'integer', example: 5 },
          },
        },
      },
    },
    paths: {
      // 健康检查
      '/health': {
        get: {
          tags: ['Health'],
          summary: '健康检查',
          description: '快速健康检查端点',
          responses: {
            '200': {
              description: '服务正常',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      success: { type: 'boolean', example: true },
                      data: {
                        type: 'object',
                        properties: {
                          status: { type: 'string', example: 'healthy' },
                          timestamp: { type: 'string', format: 'date-time' },
                          uptime: { type: 'number' },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/health/detailed': {
        get: {
          tags: ['Health'],
          summary: '详细健康检查',
          description: '包含所有组件状态的详细健康检查',
          responses: {
            '200': {
              description: '健康状态详情',
            },
          },
        },
      },
      // 用户相关路径将从路由自动生成
    },
  },
  apis: ['./src/modules/**/*.router.ts', './src/routes/*.ts'],
};

export const swaggerSpec = swaggerJsdoc(options);

// ===========================================
// Swagger UI 路由
// ===========================================
export function setupSwagger(app: Express): void {
  // Swagger UI
  app.use(
    '/api/docs',
    swaggerUi.serve,
    swaggerUi.setup(swaggerSpec, {
      customCss: `
        .swagger-ui .topbar { display: none }
        .swagger-ui .info .title { font-size: 2em }
      `,
      customSiteTitle: 'Express Enterprise API 文档',
      customfavIcon: '/favicon.ico',
      swaggerOptions: {
        persistAuthorization: true,
        displayRequestDuration: true,
        docExpansion: 'list',
        filter: true,
      },
    })
  );

  // OpenAPI JSON
  app.get('/api/docs.json', (_req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.send(swaggerSpec);
  });

  // 缓存统计端点 (开发环境)
  if (config.app.isDev) {
    app.get(
      '/api/v1/debug/cache/stats',
      asyncHandler(async (_req, res) => {
        const stats = getCacheStats();
        const memUsage = process.memoryUsage();
        
        res.json({
          success: true,
          data: {
            cache: stats,
            memory: {
              rss: `${Math.round(memUsage.rss / 1024 / 1024)}MB`,
              heapUsed: `${Math.round(memUsage.heapUsed / 1024 / 1024)}MB`,
              heapTotal: `${Math.round(memUsage.heapTotal / 1024 / 1024)}MB`,
            },
            uptime: process.uptime(),
          },
        });
      })
    );

    // 数据库状态
    app.get(
      '/api/v1/debug/db/stats',
      asyncHandler(async (_req, res) => {
        try {
          const result = await prisma.$queryRaw<
            Array<{ Tables_in_database: string }>
          >`SHOW TABLES`;
          
          res.json({
            success: true,
            data: {
              connected: true,
              tables: result.length,
            },
          });
        } catch {
          res.status(503).json({
            success: false,
            error: { code: 'DB_ERROR', message: 'Database unavailable' },
          });
        }
      })
    );
  }
}
