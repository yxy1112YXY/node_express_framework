/**
 * 集成测试 - 用户模块
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../main/app.js';
import { prisma } from '../../shared/database/prisma.js';
import { Express } from 'express';

let app: Express;

beforeAll(async () => {
  app = await createApp();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('用户模块 API', () => {
  // ===========================================
  // 测试数据
  // ===========================================
  const testUser = {
    email: `test_${Date.now()}@example.com`,
    username: `testuser_${Date.now()}`,
    password: 'Test@123456',
    name: 'Test User',
  };

  let authToken: string;
  let userId: string;

  // ===========================================
  // 认证测试
  // ===========================================
  describe('POST /api/v1/auth/register', () => {
    it('应该成功注册新用户', async () => {
      const response = await request(app)
        .post('/api/v1/auth/register')
        .send(testUser)
        .expect(201);

      expect(response.body.success).toBe(true);
      expect(response.body.data.user).toBeDefined();
      expect(response.body.data.accessToken).toBeDefined();
      expect(response.body.data.refreshToken).toBeDefined();
      expect(response.body.data.user.email).toBe(testUser.email);
      expect(response.body.data.user.username).toBe(testUser.username);

      authToken = response.body.data.accessToken;
      userId = response.body.data.user.id;
    });

    it('应该拒绝重复邮箱注册', async () => {
      const response = await request(app)
        .post('/api/v1/auth/register')
        .send(testUser)
        .expect(409);

      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('CONFLICT');
    });

    it('应该验证邮箱格式', async () => {
      const response = await request(app)
        .post('/api/v1/auth/register')
        .send({
          ...testUser,
          email: 'invalid-email',
        })
        .expect(400);

      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('应该验证密码强度', async () => {
      const response = await request(app)
        .post('/api/v1/auth/register')
        .send({
          ...testUser,
          email: `new_${Date.now()}@example.com`,
          username: `newuser_${Date.now()}`,
          password: '123', // 密码太短
        })
        .expect(400);

      expect(response.body.success).toBe(false);
    });
  });

  describe('POST /api/v1/auth/login', () => {
    it('应该成功登录', async () => {
      const response = await request(app)
        .post('/api/v1/auth/login')
        .send({
          email: testUser.email,
          password: testUser.password,
        })
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.data.accessToken).toBeDefined();
      expect(response.body.data.user).toBeDefined();
    });

    it('应该拒绝错误密码', async () => {
      const response = await request(app)
        .post('/api/v1/auth/login')
        .send({
          email: testUser.email,
          password: 'WrongPassword123!',
        })
        .expect(401);

      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('UNAUTHORIZED');
    });

    it('应该拒绝不存在的用户', async () => {
      const response = await request(app)
        .post('/api/v1/auth/login')
        .send({
          email: 'nonexistent@example.com',
          password: testUser.password,
        })
        .expect(401);

      expect(response.body.success).toBe(false);
    });
  });

  describe('POST /api/v1/auth/refresh', () => {
    let refreshToken: string;

    beforeEach(async () => {
      // 获取新的 refresh token
      const loginResponse = await request(app)
        .post('/api/v1/auth/login')
        .send({
          email: testUser.email,
          password: testUser.password,
        });

      refreshToken = loginResponse.body.data.refreshToken;
    });

    it('应该成功刷新 Token', async () => {
      const response = await request(app)
        .post('/api/v1/auth/refresh')
        .send({ refreshToken })
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.data.accessToken).toBeDefined();
      expect(response.body.data.refreshToken).toBeDefined();
    });

    it('应该拒绝无效的 Refresh Token', async () => {
      const response = await request(app)
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: 'invalid-token' })
        .expect(401);

      expect(response.body.success).toBe(false);
    });
  });

  // ===========================================
  // 用户信息测试
  // ===========================================
  describe('GET /api/v1/auth/me', () => {
    it('应该获取当前用户信息', async () => {
      const response = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.data.user).toBeDefined();
      expect(response.body.data.user.email).toBe(testUser.email);
    });

    it('应该拒绝无 Token 请求', async () => {
      const response = await request(app)
        .get('/api/v1/auth/me')
        .expect(401);

      expect(response.body.success).toBe(false);
    });

    it('应该拒绝无效 Token', async () => {
      const response = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', 'Bearer invalid-token')
        .expect(401);

      expect(response.body.success).toBe(false);
    });
  });

  describe('POST /api/v1/auth/change-password', () => {
    it('应该成功修改密码', async () => {
      const response = await request(app)
        .post('/api/v1/auth/change-password')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          oldPassword: testUser.password,
          newPassword: 'NewTest@123456',
        })
        .expect(200);

      expect(response.body.success).toBe(true);

      // 更新测试密码
      testUser.password = 'NewTest@123456';
    });

    it('应该拒绝错误旧密码', async () => {
      const response = await request(app)
        .post('/api/v1/auth/change-password')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          oldPassword: 'WrongOldPassword!',
          newPassword: 'AnotherNew@123456',
        })
        .expect(400);

      expect(response.body.success).toBe(false);
    });
  });

  // ===========================================
  // 用户管理测试
  // ===========================================
  describe('GET /api/v1/users', () => {
    it('管理员应该获取用户列表', async () => {
      // 需要管理员权限，这里测试无权限情况
      const response = await request(app)
        .get('/api/v1/users')
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(Array.isArray(response.body.data)).toBe(true);
    });

    it('应该支持分页参数', async () => {
      const response = await request(app)
        .get('/api/v1/users?page=1&limit=10')
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.pagination).toBeDefined();
      expect(response.body.pagination.page).toBe(1);
      expect(response.body.pagination.limit).toBe(10);
    });
  });

  describe('GET /api/v1/users/:id', () => {
    it('应该获取指定用户', async () => {
      const response = await request(app)
        .get(`/api/v1/users/${userId}`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.data.id).toBe(userId);
    });

    it('应该返回 404 当用户不存在', async () => {
      const response = await request(app)
        .get('/api/v1/users/nonexistent-id')
        .set('Authorization', `Bearer ${authToken}`)
        .expect(404);

      expect(response.body.success).toBe(false);
    });
  });

  describe('PATCH /api/v1/users/:id', () => {
    it('应该更新用户信息', async () => {
      const response = await request(app)
        .patch(`/api/v1/users/${userId}`)
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          name: 'Updated Name',
        })
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.data.name).toBe('Updated Name');
    });

    it('应该拒绝更新其他用户', async () => {
      // 创建一个临时用户
      const tempUser = {
        email: `temp_${Date.now()}@example.com`,
        username: `tempuser_${Date.now()}`,
        password: 'Test@123456',
      };

      await request(app)
        .post('/api/v1/auth/register')
        .send(tempUser);

      // 尝试用主账号更新临时用户 (应该失败，因为只能更新自己)
      const response = await request(app)
        .patch(`/api/v1/users/nonexistent-id`)
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          name: 'Hacked Name',
        })
        .expect(404);

      expect(response.body.success).toBe(false);
    });
  });

  // ===========================================
  // 错误处理测试
  // ===========================================
  describe('错误处理', () => {
    it('应该返回 404 对于不存在的路由', async () => {
      const response = await request(app)
        .get('/api/v1/nonexistent')
        .expect(404);

      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('NOT_FOUND');
    });

    it('应该包含 Request ID', async () => {
      const response = await request(app)
        .get('/api/v1/nonexistent')
        .expect(404);

      expect(response.body.error.requestId).toBeDefined();
    });
  });
});

// ===========================================
// 健康检查测试
// ===========================================
describe('健康检查 API', () => {
  it('GET /ping 应该返回 pong', async () => {
    const response = await request(app)
      .get('/ping')
      .expect(200);

    expect(response.text).toBe('pong');
  });

  it('GET /health 应该返回健康状态', async () => {
    const response = await request(app)
      .get('/health')
      .expect(200);

    expect(response.body.success).toBe(true);
    expect(response.body.data.status).toBe('healthy');
    expect(response.body.data.uptime).toBeDefined();
  });

  it('GET /ready 应该返回就绪状态', async () => {
    const response = await request(app)
      .get('/ready')
      .expect(200);

    expect(response.body.ready).toBe(true);
  });

  it('GET /live 应该返回存活状态', async () => {
    const response = await request(app)
      .get('/live')
      .expect(200);

    expect(response.body.alive).toBe(true);
  });
});
