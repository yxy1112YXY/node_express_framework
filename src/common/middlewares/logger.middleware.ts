import { Request, Response, NextFunction } from 'express';

/**
 * 请求日志中间件
 * 记录请求信息
 */
export function loggerMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  // 记录请求开始时间
  const startTime = Date.now();
  req.requestStartTime = startTime;

  // 请求 ID
  const requestId = generateRequestId();
  req.headers['x-request-id'] = requestId;

  // 请求开始日志
  logRequestStart(req, requestId);

  // 响应完成时记录
  res.on('finish', () => {
    const duration = Date.now() - startTime;
    logRequestEnd(req, res, duration, requestId);
  });

  next();
}

/**
 * 生成请求 ID
 */
function generateRequestId(): string {
  return `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
}

/**
 * 记录请求开始
 */
function logRequestStart(req: Request, requestId: string): void {
  const { method, path, ip } = req;
  
  if (process.env.NODE_ENV === 'development') {
    console.log(`➡️  [${requestId}] ${method} ${path} - ${ip}`);
  }
}

/**
 * 记录请求结束
 */
function logRequestEnd(
  req: Request,
  res: Response,
  duration: number,
  requestId: string
): void {
  const { method, path, statusCode } = req;
  const userId = req.user?.id || '-';
  
  // 根据状态码选择颜色
  const statusColor = getStatusColor(statusCode);
  const durationColor = duration > 1000 ? '\x1b[33m' : '\x1b[36m'; // 超过1秒变黄色

  if (process.env.NODE_ENV === 'development') {
    console.log(
      `${statusColor}⬅️  [${requestId}]${statusCode} ${method} ${path}${statusColor} - ${durationColor}${duration}ms${statusColor} - user:${userId}\x1b[0m`
    );
  } else {
    // 生产环境 JSON 格式日志
    console.log(
      JSON.stringify({
        type: 'access',
        requestId,
        method,
        path,
        statusCode,
        duration,
        userId,
        ip: req.ip,
        userAgent: req.get('user-agent'),
        timestamp: new Date().toISOString(),
      })
    );
  }
}

/**
 * 根据状态码获取颜色
 */
function getStatusColor(statusCode: number): string {
  if (statusCode >= 500) return '\x1b[31m'; // 红色 - 服务器错误
  if (statusCode >= 400) return '\x1b[33m'; // 黄色 - 客户端错误
  if (statusCode >= 300) return '\x1b[36m'; // 青色 - 重定向
  return '\x1b[32m'; // 绿色 - 成功
}
