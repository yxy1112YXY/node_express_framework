/**
 * API 版本控制与路由管理
 * 支持多版本共存、版本迁移、废弃警告
 */

import { Router, Request, Response, NextFunction } from 'express';
import { config } from '../config/env.js';
import { logger } from './utils/logger.js';

// ===========================================
// 类型定义
// ===========================================

export interface VersionConfig {
  version: string;
  deprecated?: boolean;
  sunsetDate?: string;
  deprecationMessage?: string;
  prefix: string;
}

export interface ApiVersion {
  v1: VersionConfig;
  v2: VersionConfig;
}

// ===========================================
// 版本配置
// ===========================================

export const API_VERSIONS: ApiVersion = {
  v1: {
    version: '1.0.0',
    deprecated: false,
    prefix: '/v1',
  },
  v2: {
    version: '2.0.0',
    deprecated: false,
    prefix: '/v2',
  },
};

// ===========================================
// 版本检测与路由
// ===========================================

/**
 * 从 URL 路径提取版本
 */
export function extractVersionFromPath(path: string): string | null {
  const match = path.match(/^\/api\/(v\d+)/);
  return match ? match[1] : null;
}

/**
 * 从 Accept header 提取版本
 */
export function extractVersionFromAcceptHeader(accept: string | undefined): string | null {
  if (!accept) return null;
  
  // 查找 application/vnd.api+json 或类似格式
  const match = accept.match(/version=(\d+)/);
  if (match) {
    return `v${match[1]}`;
  }
  
  // 查找 application/vnd.app.v1+json
  const vMatch = accept.match(/v(\d+)/);
  if (vMatch) {
    return `v${vMatch[1]}`;
  }
  
  return null;
}

/**
 * 版本检测中间件
 */
export function versionDetector(req: Request, _res: Response, next: NextFunction): void {
  // 优先从路径获取版本
  let version = extractVersionFromPath(req.path);
  
  // 如果没有，从 query 参数获取
  if (!version && req.query.version) {
    version = `v${req.query.version}`;
  }
  
  // 如果还是没有，从 Accept header 获取
  if (!version) {
    version = extractVersionFromAcceptHeader(req.headers.accept);
  }
  
  // 默认使用最新版本
  req.apiVersion = version || 'v2';
  next();
}

// 扩展 Request 类型
declare global {
  namespace Express {
    interface Request {
      apiVersion?: string;
    }
  }
}

// ===========================================
// 废弃警告中间件
// ===========================================

export function deprecatedWarning(req: Request, res: Response, next: NextFunction): void {
  const version = req.apiVersion;
  if (!version) return next();

  const versionConfig = API_VERSIONS[version as keyof ApiVersion];
  
  if (versionConfig?.deprecated) {
    const sunsetDate = versionConfig.sunsetDate 
      ? ` Sunset date: ${versionConfig.sunsetDate}` 
      : '';
    const message = versionConfig.deprecationMessage || 
      `This API version is deprecated and will be removed.${sunsetDate}`;
    
    logger.warn({ 
      version, 
      path: req.path,
      method: req.method,
      sunsetDate: versionConfig.sunsetDate 
    }, 'Deprecated API version accessed');

    // 添加废弃警告响应头
    res.setHeader('Deprecation', 'true');
    res.setHeader('Sunset', versionConfig.sunsetDate || '');
    res.setHeader('Link', `<${config.app.apiPrefix}/v2${req.path}>; rel="successor-version"`);
    
    // 如果请求没有明确要求使用废弃版本，可以重定向到新版本
    // 但这里我们只是添加警告头，让客户端自己决定
  }
  
  next();
}

// ===========================================
// 版本化路由工厂
// ===========================================

export interface RouteConfig {
  method: 'get' | 'post' | 'put' | 'patch' | 'delete';
  path: string;
  handler: (req: Request, res: Response, next: NextFunction) => void;
  deprecated?: boolean;
  deprecatedMessage?: string;
  since?: string;
  removedIn?: string;
}

export interface VersionedRouter {
  router: Router;
  version: string;
  config: VersionConfig;
  deprecated: boolean;
}

/**
 * 创建版本化路由
 */
export function createVersionedRouter(version: keyof ApiVersion): VersionedRouter {
  const router = Router();
  const versionConfig = API_VERSIONS[version];

  if (!versionConfig) {
    throw new Error(`Unknown API version: ${version}`);
  }

  return {
    router,
    version,
    config: versionConfig,
    deprecated: !!versionConfig.deprecated,
  };
}

/**
 * 注册版本化路由
 */
export function registerVersionedRoutes(
  app: ReturnType<typeof Router>,
  routes: Array<{
    version: keyof ApiVersion;
    routes: RouteConfig[];
  }>
): void {
  for (const { version, routes: versionRoutes } of routes) {
    const versionedRouter = createVersionedRouter(version);

    for (const route of versionRoutes) {
      const { method, path, handler, deprecated, deprecatedMessage, since, removedIn } = route;

      const routeHandler = async (req: Request, res: Response, next: NextFunction) => {
        // 添加路由元信息
        req.routeMeta = {
          version,
          deprecated: deprecated || versionedRouter.deprecated,
          since,
          removedIn,
        };

        // 如果路由废弃，添加警告头
        if (deprecated || versionedRouter.deprecated) {
          res.setHeader('Warning', `299 - "${deprecatedMessage || 'This endpoint is deprecated'}"`);
        }

        await handler(req, res, next);
      };

      // 添加到路由
      switch (method) {
        case 'get':
          versionedRouter.router.get(path, routeHandler);
          break;
        case 'post':
          versionedRouter.router.post(path, routeHandler);
          break;
        case 'put':
          versionedRouter.router.put(path, routeHandler);
          break;
        case 'patch':
          versionedRouter.router.patch(path, routeHandler);
          break;
        case 'delete':
          versionedRouter.router.delete(path, routeHandler);
          break;
      }

      logger.debug({ version, method, path }, 'Route registered');
    }

    // 注册路由到应用
    app.use(`${config.app.apiPrefix}/${version}`, versionedRouter.router);

    if (versionedRouter.deprecated) {
      logger.warn({ version }, 'Versioned router is deprecated');
    }
  }
}

// 扩展 Request 类型
declare global {
  namespace Express {
    interface Request {
      routeMeta?: {
        version: string;
        deprecated?: boolean;
        since?: string;
        removedIn?: string;
      };
    }
  }
}

// ===========================================
// 版本兼容性检查
// ===========================================

export interface CompatibilityResult {
  compatible: boolean;
  breaking: string[];
  warnings: string[];
}

export function checkCompatibility(
  clientVersion: string,
  requiredVersion: string
): CompatibilityResult {
  const result: CompatibilityResult = {
    compatible: true,
    breaking: [],
    warnings: [],
  };

  const clientMajor = parseInt(clientVersion.replace('v', ''));
  const requiredMajor = parseInt(requiredVersion.replace('v', ''));

  if (clientMajor < requiredMajor) {
    result.compatible = false;
    result.breaking.push(`Client version ${clientVersion} is not compatible with required version ${requiredVersion}`);
  }

  return result;
}

// ===========================================
// API 文档生成辅助
// ===========================================

export interface ApiDocEndpoint {
  path: string;
  method: string;
  version: string;
  deprecated?: boolean;
  since?: string;
  removedIn?: string;
  summary?: string;
  description?: string;
  parameters?: any[];
  responses?: Record<string, any>;
}

export function generateApiDoc(routes: RouteConfig[], version: string): ApiDocEndpoint[] {
  return routes.map((route) => ({
    path: route.path,
    method: route.method.toUpperCase(),
    version,
    deprecated: route.deprecated,
    since: route.since,
    removedIn: route.removedIn,
  }));
}

export default {
  extractVersionFromPath,
  extractVersionFromAcceptHeader,
  versionDetector,
  deprecatedWarning,
  createVersionedRouter,
  registerVersionedRoutes,
  checkCompatibility,
  generateApiDoc,
  API_VERSIONS,
};
