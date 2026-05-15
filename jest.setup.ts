import 'dotenv/config';

// Jest 测试设置文件

// 测试环境变量
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-jwt-secret-key-for-testing-purposes';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-key-for-testing';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || 'mysql://root:password@localhost:3306/express_test';

// 全局超时设置
jest.setTimeout(10000);

// 清理操作
afterAll(async () => {
  // 等待所有异步操作完成
  await new Promise((resolve) => setTimeout(resolve, 100));
});
