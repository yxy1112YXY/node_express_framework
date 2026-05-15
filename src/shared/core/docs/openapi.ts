/**
 * OpenAPI 文档生成器
 * 生成完整的 OpenAPI 3.1 规范，支持示例请求/响应
 */

import { Application } from 'express';
import swaggerJsdoc from 'swagger-jsdoc';
import { logger } from '../utils/logger.js';

// ===========================================
// 类型定义
// ===========================================

export interface OpenApiOptions {
  title: string;
  version: string;
  description?: string;
  servers?: OpenApiServer[];
  tags?: OpenApiTag[];
  security?: Record<string, unknown>[];
}

export interface OpenApiServer {
  url: string;
  description?: string;
  variables?: Record<string, { default: string; description?: string }>;
}

export interface OpenApiTag {
  name: string;
  description?: string;
}

export interface RouteDefinition {
  method: string;
  path: string;
  handler?: string;
  middleware?: string[];
  summary?: string;
  description?: string;
  tags?: string[];
  parameters?: ParameterDefinition[];
  requestBody?: RequestBodyDefinition;
  responses?: Record<string, ResponseDefinition>;
  security?: Record<string, string[]>;
}

export interface ParameterDefinition {
  name: string;
  in: 'query' | 'path' | 'header' | 'cookie';
  required?: boolean;
  description?: string;
  schema?: Record<string, unknown>;
  example?: unknown;
}

export interface RequestBodyDefinition {
  required?: boolean;
  description?: string;
  content?: Record<string, MediaTypeDefinition>;
}

export interface MediaTypeDefinition {
  schema?: Record<string, unknown>;
  example?: unknown;
}

export interface ResponseDefinition {
  description: string;
  content?: Record<string, MediaTypeDefinition>;
  headers?: Record<string, { description?: string; schema?: Record<string, unknown> }>;
}

// ===========================================
// OpenAPI 生成器
// ===========================================

class OpenApiGenerator {
  private options: OpenApiOptions;
  private routes: RouteDefinition[] = [];

  constructor(options: OpenApiOptions) {
    this.options = options;
  }

  /**
   * 注册路由
   */
  registerRoute(route: RouteDefinition): void {
    this.routes.push(route);
  }

  /**
   * 注册多个路由
   */
  registerRoutes(routes: RouteDefinition[]): void {
    this.routes.push(...routes);
  }

  /**
   * 生成 OpenAPI 规范
   */
  generate(): Record<string, unknown> {
    const spec = this.buildSpec();

    // 添加路径
    spec.paths = this.buildPaths();

    // 添加组件
    spec.components = this.buildComponents();

    return spec;
  }

  /**
   * 构建基本规范
   */
  private buildSpec(): Record<string, unknown> {
    return {
      openapi: '3.1.0',
      info: {
        title: this.options.title,
        version: this.options.version,
        description: this.options.description,
        contact: {
          name: 'API Support',
          email: 'support@example.com',
        },
        license: {
          name: 'MIT',
          url: 'https://opensource.org/licenses/MIT',
        },
      },
      servers: this.options.servers || [
        { url: '/api/v1', description: 'Current API version' },
      ],
      tags: this.options.tags || [],
      security: this.options.security || [{ bearerAuth: [] }],
    };
  }

  /**
   * 构建路径
   */
  private buildPaths(): Record<string, Record<string, unknown>> {
    const paths: Record<string, Record<string, unknown>> = {};

    for (const route of this.routes) {
      const pathItem = paths[route.path] || {};
      const method = route.method.toLowerCase();

      pathItem[method] = {
        summary: route.summary || route.handler || 'Endpoint',
        description: route.description,
        tags: route.tags,
        parameters: this.buildParameters(route.parameters),
        requestBody: this.buildRequestBody(route.requestBody),
        responses: this.buildResponses(route.responses),
        security: route.security,
      };

      paths[route.path] = pathItem;
    }

    return paths;
  }

  /**
   * 构建参数
   */
  private buildParameters(params?: ParameterDefinition[]): Record<string, unknown>[] {
    if (!params) return [];

    return params.map((param) => ({
      name: param.name,
      in: param.in,
      required: param.required,
      description: param.description,
      schema: param.schema || { type: 'string' },
      example: param.example,
    }));
  }

  /**
   * 构建请求体
   */
  private buildRequestBody(body?: RequestBodyDefinition): Record<string, unknown> | undefined {
    if (!body) return undefined;

    return {
      required: body.required,
      description: body.description,
      content: body.content || {
        'application/json': {
          schema: { type: 'object' },
          example: {},
        },
      },
    };
  }

  /**
   * 构建响应
   */
  private buildResponses(responses?: Record<string, ResponseDefinition>): Record<string, unknown> {
    if (!responses) {
      // 默认响应
      return {
        '200': {
          description: 'Successful response',
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/ApiResponse' },
            },
          },
        },
        '400': {
          description: 'Bad request',
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/ErrorResponse' },
            },
          },
        },
        '401': {
          description: 'Unauthorized',
        },
        '500': {
          description: 'Internal server error',
        },
      };
    }

    const builtResponses: Record<string, unknown> = {};

    for (const [code, response] of Object.entries(responses)) {
      builtResponses[code] = {
        description: response.description,
        content: response.content,
        headers: response.headers,
      };
    }

    return builtResponses;
  }

  /**
   * 构建组件
   */
  private buildComponents(): Record<string, unknown> {
    return {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
        },
        apiKey: {
          type: 'apiKey',
          in: 'header',
          name: 'X-API-Key',
        },
      },
      schemas: {
        ApiResponse: {
          type: 'object',
          properties: {
            success: { type: 'boolean' },
            data: { type: 'object', description: 'Response data' },
            meta: {
              type: 'object',
              properties: {
                timestamp: { type: 'string', format: 'date-time' },
                requestId: { type: 'string' },
              },
            },
          },
        },
        ErrorResponse: {
          type: 'object',
          properties: {
            success: { type: 'boolean', example: false },
            error: {
              type: 'object',
              properties: {
                code: { type: 'string', example: 'ERROR_CODE' },
                message: { type: 'string', example: 'Error message' },
                requestId: { type: 'string' },
                details: { type: 'object' },
              },
            },
          },
        },
        PaginationParams: {
          type: 'object',
          properties: {
            page: { type: 'integer', minimum: 1, example: 1 },
            limit: { type: 'integer', minimum: 1, maximum: 100, example: 20 },
            sort: { type: 'string', example: 'createdAt' },
            order: { type: 'string', enum: ['asc', 'desc'], example: 'desc' },
          },
        },
        CursorPagination: {
          type: 'object',
          properties: {
            cursor: { type: 'string', description: 'Base64 encoded cursor' },
            limit: { type: 'integer', minimum: 1, maximum: 100, example: 20 },
          },
        },
        PaginatedResponse: {
          type: 'object',
          properties: {
            success: { type: 'boolean' },
            data: { type: 'array', items: { type: 'object' } },
            pagination: {
              type: 'object',
              properties: {
                total: { type: 'integer' },
                page: { type: 'integer' },
                limit: { type: 'integer' },
                totalPages: { type: 'integer' },
              },
            },
            meta: {
              type: 'object',
              properties: {
                requestId: { type: 'string' },
              },
            },
          },
        },
        User: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            email: { type: 'string', format: 'email' },
            name: { type: 'string' },
            role: { type: 'string', enum: ['admin', 'user', 'guest'] },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
          },
        },
        HealthStatus: {
          type: 'object',
          properties: {
            status: { type: 'string', enum: ['healthy', 'degraded', 'unhealthy'] },
            timestamp: { type: 'string', format: 'date-time' },
            uptime: { type: 'number' },
            version: { type: 'string' },
            environment: { type: 'string' },
            score: { type: 'number', description: 'Health score 0-100' },
          },
        },
      },
      responses: {
        '400': {
          description: 'Bad request',
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/ErrorResponse' },
            },
          },
        },
        '401': {
          description: 'Unauthorized',
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/ErrorResponse' },
            },
          },
        },
        '403': {
          description: 'Forbidden',
        },
        '404': {
          description: 'Not found',
        },
        '429': {
          description: 'Too many requests',
          headers: {
            'Retry-After': {
              description: 'Seconds to wait before retrying',
              schema: { type: 'integer' },
            },
          },
        },
        '500': {
          description: 'Internal server error',
        },
      },
    };
  }
}

// ===========================================
// 创建默认实例
// ===========================================

export const openApiGenerator = new OpenApiGenerator({
  title: 'Express Enterprise API',
  version: process.env.npm_package_version || '1.0.0',
  description: 'Enterprise-grade REST API with Clean Architecture',
  servers: [
    { url: '/api/v1', description: 'Current API version' },
    { url: '/api/v2', description: 'Next API version', variables: { version: { default: 'v2' } } },
  ],
  tags: [
    { name: 'Health', description: 'Health check endpoints' },
    { name: 'Auth', description: 'Authentication endpoints' },
    { name: 'Users', description: 'User management endpoints' },
  ],
  security: [{ bearerAuth: [] }],
});

// ===========================================
// 便捷函数
// ===========================================

export function registerEndpoint(route: RouteDefinition): void {
  openApiGenerator.registerRoute(route);
}

export function generateOpenApiSpec(): Record<string, unknown> {
  return openApiGenerator.generate();
}

export function setupSwaggerDocs(app: Application): void {
  const swaggerSpec = generateOpenApiSpec();

  app.get('/api/docs/openapi.json', (_req, res) => {
    res.json(swaggerSpec);
  });

  app.get('/api/docs/yaml', (_req, res) => {
    res.type('application/yaml').send(convertToYaml(swaggerSpec));
  });

  logger.info('OpenAPI documentation available at /api/docs/openapi.json');
}

/**
 * 简单的 YAML 转换
 */
function convertToYaml(obj: unknown, indent = 0): string {
  const spaces = '  '.repeat(indent);

  if (obj === null || obj === undefined) {
    return 'null\n';
  }

  if (typeof obj === 'string') {
    return `"${obj}"\n`;
  }

  if (typeof obj === 'number' || typeof obj === 'boolean') {
    return `${obj}\n`;
  }

  if (Array.isArray(obj)) {
    if (obj.length === 0) return '[]\n';

    return obj.map((item) => `${spaces}- ${convertToYaml(item, indent + 1).trim()}`).join('\n');
  }

  if (typeof obj === 'object') {
    const entries = Object.entries(obj as Record<string, unknown>);
    if (entries.length === 0) return '{}\n';

    return entries
      .map(([key, value]) => {
        if (typeof value === 'object' && value !== null) {
          return `${spaces}${key}:\n${convertToYaml(value, indent + 1)}`;
        }
        return `${spaces}${key}: ${convertToYaml(value)}`;
      })
      .join('\n');
  }

  return '';
}

export default {
  OpenApiGenerator,
  openApiGenerator,
  registerEndpoint,
  generateOpenApiSpec,
  setupSwaggerDocs,
};
