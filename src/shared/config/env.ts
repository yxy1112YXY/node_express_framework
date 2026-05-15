import 'dotenv/config';
import { z } from 'zod';

/**
 * 环境变量验证 Schema
 * 使用 Zod 进行运行时类型验证
 */
const envSchema = z.object({
  // ===========================================
  // 应用配置
  // ===========================================
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.string().default('3000').transform(Number),
  API_PREFIX: z.string().default('/api/v1'),
  APP_NAME: z.string().default('Express Enterprise API'),
  
  // ===========================================
  // 数据库配置
  // ===========================================
  DATABASE_URL: z.string().url('Invalid database URL'),
  DATABASE_LOG: z.string().default('error').transform(val => val === 'true'),
  
  // ===========================================
  // Redis 配置 (可选，用于缓存和限流)
  // ===========================================
  REDIS_URL: z.string().url().optional(),
  REDIS_ENABLED: z.string().default('false').transform(val => val === 'true'),
  
  // ===========================================
  // JWT 配置
  // ===========================================
  JWT_SECRET: z.string().min(32, 'JWT Secret must be at least 32 characters'),
  JWT_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_SECRET: z.string().min(32),
  JWT_REFRESH_EXPIRES_IN: z.string().default('7d'),
  
  // ===========================================
  // 安全配置
  // ===========================================
  BCRYPT_ROUNDS: z.string().default('12').transform(Number),
  CORS_ORIGIN: z.string().default('http://localhost:3000'),
  CORS_CREDENTIALS: z.string().default('true').transform(val => val === 'true'),
  
  // ===========================================
  // 日志配置
  // ===========================================
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  LOG_PRETTY: z.string().default('true').transform(val => val === 'true'),
  
  // ===========================================
  // 限流配置
  // ===========================================
  RATE_LIMIT_WINDOW_MS: z.string().default('60000').transform(Number),
  RATE_LIMIT_MAX_REQUESTS: z.string().default('100').transform(Number),
  
  // ===========================================
  // 请求限制
  // ===========================================
  REQUEST_BODY_LIMIT: z.string().default('10kb'),
  
  // ===========================================
  // 测试配置
  // ===========================================
  TEST_DATABASE_URL: z.string().url().optional(),
});

/**
 * 验证环境变量
 */
const parseResult = envSchema.safeParse(process.env);

if (!parseResult.success) {
  console.error('❌ Invalid environment variables:');
  console.error(parseResult.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parseResult.data;

/**
 * 应用配置 (只读)
 */
export const config = {
  // 应用
  app: {
    name: env.APP_NAME,
    env: env.NODE_ENV,
    port: env.PORT,
    apiPrefix: env.API_PREFIX,
    isDev: env.NODE_ENV === 'development',
    isProd: env.NODE_ENV === 'production',
    isTest: env.NODE_ENV === 'test',
  },
  
  // 数据库
  database: {
    url: env.DATABASE_URL,
    logging: env.DATABASE_LOG,
  },
  
  // Redis
  redis: {
    url: env.REDIS_URL,
    enabled: env.REDIS_ENABLED,
  },
  
  // JWT
  jwt: {
    secret: env.JWT_SECRET,
    expiresIn: env.JWT_EXPIRES_IN,
    refreshSecret: env.JWT_REFRESH_SECRET,
    refreshExpiresIn: env.JWT_REFRESH_EXPIRES_IN,
  },
  
  // 安全
  security: {
    bcryptRounds: env.BCRYPT_ROUNDS,
    corsOrigin: env.CORS_ORIGIN,
    corsCredentials: env.CORS_CREDENTIALS,
  },
  
  // 日志
  log: {
    level: env.LOG_LEVEL,
    pretty: env.LOG_PRETTY,
  },
  
  // 限流
  rateLimit: {
    windowMs: env.RATE_LIMIT_WINDOW_MS,
    max: env.RATE_LIMIT_MAX_REQUESTS,
  },
  
  // 请求
  request: {
    bodyLimit: env.REQUEST_BODY_LIMIT,
  },
} as const;

export type Config = typeof config;
export type AppConfig = typeof config.app;
