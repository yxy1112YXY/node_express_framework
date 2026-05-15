import 'dotenv/config';

// 测试环境配置
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-jwt-secret-key-for-testing-purposes-at-least-32-chars';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-key-for-testing-at-least-32-chars';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || 'mysql://root:password@localhost:3306/express_test';

// 全局测试设置
import { beforeAll, afterAll } from 'vitest';

beforeAll(() => {
  // 测试前设置
});

afterAll(async () => {
  // 测试后清理
  await new Promise((resolve) => setTimeout(resolve, 100));
});
