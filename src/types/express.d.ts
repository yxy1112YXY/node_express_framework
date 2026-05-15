import { Request } from 'express';
import { User } from '@prisma/client';

/**
 * 扩展 Express Request 接口
 */
declare global {
  namespace Express {
    interface Request {
      /**
       * 当前登录用户
       */
      user?: User;
      
      /**
       * 用户是否已认证
       */
      isAuthenticated?: boolean;
      
      /**
       * 请求开始时间 (用于计算响应时间)
       */
      requestStartTime?: number;
      
      /**
       * 验证后的请求体
       */
      validatedBody?: Record<string, unknown>;
      
      /**
       * 验证后的查询参数
       */
      validatedQuery?: Record<string, unknown>;
      
      /**
       * 验证后的路由参数
       */
      validatedParams?: Record<string, unknown>;
    }
  }
}

export {};
