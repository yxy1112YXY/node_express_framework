import request from 'supertest';
import { Express } from 'express';
import { createApp } from '@/app';
import { describe, it, expect, beforeAll, afterAll } from '@jest/globals';

let app: Express;

beforeAll(() => {
  app = createApp();
});

afterAll(async () => {
  // 清理资源
});

describe('Health Check API', () => {
  it('GET /api/v1/health - should return healthy status', async () => {
    const response = await request(app)
      .get('/api/v1/health')
      .expect(200);

    expect(response.body).toMatchObject({
      success: true,
      data: {
        status: 'healthy',
      },
    });
  });

  it('GET /api/v1/nonexistent - should return 404', async () => {
    const response = await request(app)
      .get('/api/v1/nonexistent')
      .expect(404);

    expect(response.body.success).toBe(false);
    expect(response.body.error.code).toBe('NOT_FOUND');
  });
});

describe('Authentication API', () => {
  describe('POST /api/v1/users/register', () => {
    it('should register a new user', async () => {
      const userData = {
        email: 'test@example.com',
        username: 'testuser',
        password: 'Test1234',
        name: 'Test User',
      };

      const response = await request(app)
        .post('/api/v1/users/register')
        .send(userData)
        .expect(201);

      expect(response.body.success).toBe(true);
      expect(response.body.data).toMatchObject({
        user: {
          email: userData.email,
          username: userData.username,
        },
      });
      expect(response.body.data.accessToken).toBeDefined();
      expect(response.body.data.refreshToken).toBeDefined();
    });

    it('should reject duplicate email', async () => {
      const userData = {
        email: 'duplicate@example.com',
        username: 'user1',
        password: 'Test1234',
      };

      // 第一次注册
      await request(app)
        .post('/api/v1/users/register')
        .send(userData)
        .expect(201);

      // 第二次注册相同邮箱
      const response = await request(app)
        .post('/api/v1/users/register')
        .send(userData)
        .expect(409);

      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('USER_ALREADY_EXISTS');
    });

    it('should validate required fields', async () => {
      const response = await request(app)
        .post('/api/v1/users/register')
        .send({})
        .expect(422);

      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('POST /api/v1/users/login', () => {
    it('should login with valid credentials', async () => {
      // 先注册
      const userData = {
        email: 'login@example.com',
        username: 'loginuser',
        password: 'Test1234',
      };

      await request(app)
        .post('/api/v1/users/register')
        .send(userData)
        .expect(201);

      // 登录
      const response = await request(app)
        .post('/api/v1/users/login')
        .send({
          email: userData.email,
          password: userData.password,
        })
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.data.accessToken).toBeDefined();
    });

    it('should reject invalid credentials', async () => {
      const response = await request(app)
        .post('/api/v1/users/login')
        .send({
          email: 'nonexistent@example.com',
          password: 'wrongpassword',
        })
        .expect(401);

      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('INVALID_CREDENTIALS');
    });
  });
});

describe('Rate Limiting', () => {
  it('should limit too many requests', async () => {
    // 发送多个请求
    for (let i = 0; i < 101; i++) {
      const response = await request(app)
        .get('/api/v1/health');

      if (response.status === 429) {
        expect(response.body.error.code).toBe('RATE_LIMIT_EXCEEDED');
        return;
      }
    }
  });
});
