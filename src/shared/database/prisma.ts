import { PrismaClient } from '@prisma/client';
import { config } from '../../config/env.js';
import { logger } from '../utils/logger.js';

// 全局 Prisma 实例，避免热重载时创建多个
declare global {
  // eslint-disable-next-line no-var
  var __prisma: PrismaClient | undefined;
}

/**
 * Prisma Client 配置选项
 */
const prismaOptions = {
  log: config.app.isDev
    ? ['query', 'error', 'warn']
    : ['error'],
  errorFormat: config.app.isDev ? 'colorless' : 'minimal',
};

/**
 * 创建 Prisma Client 实例
 */
function createPrismaClient(): PrismaClient {
  const client = new PrismaClient(prismaOptions);
  
  // 开发环境记录慢查询
  if (config.app.isDev) {
    client.$on('query' as any, (e: { duration: number; query: string }) => {
      if (e.duration > 100) {
        logger.warn(
          { duration: e.duration, query: e.query },
          'Slow query detected'
        );
      }
    });
  }
  
  return client;
}

/**
 * Prisma Client 单例
 */
export const prisma = globalThis.__prisma ?? createPrismaClient();

// 开发环境保持全局实例
if (config.app.env !== 'production') {
  globalThis.__prisma = prisma;
}

/**
 * 优雅关闭数据库连接
 */
export async function disconnectPrisma(): Promise<void> {
  await prisma.$disconnect();
  logger.info('Database connection closed');
}

/**
 * 连接数据库
 */
export async function connectPrisma(): Promise<void> {
  try {
    await prisma.$connect();
    logger.info('Database connected successfully');
  } catch (error) {
    logger.error({ error }, 'Failed to connect to database');
    throw error;
  }
}

/**
 * 健康检查
 */
export async function pingDatabase(): Promise<boolean> {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return true;
  } catch (error) {
    logger.error({ error }, 'Database health check failed');
    return false;
  }
}

export default prisma;
