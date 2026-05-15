import { Request, Response, NextFunction, RequestHandler } from 'express';

/**
 * 异步处理包装器
 * 自动捕获异步函数中的错误并传递给错误中间件
 * 
 * @example
 * router.get('/users', asyncHandler(async (req, res) => {
 *   const users = await userService.getAll();
 *   res.json(users);
 * }));
 */
export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<void>
): RequestHandler {
  return (req: Request, res: Response, next: NextFunction): void => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

/**
 * Promise 返回类型的包装器
 * 用于需要保持 Promise 返回类型的场景
 */
export function toAsync<T>(
  promise: Promise<T>
): Promise<[Error | null, T | null]> {
  return promise
    .then((data): [null, T] => [null, data])
    .catch((error): [Error, null] => [error as Error, null]);
}
