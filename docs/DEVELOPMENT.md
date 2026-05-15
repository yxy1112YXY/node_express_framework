# Express Enterprise Framework - 开发文档

> 企业级 Node.js 后端框架 | Express 5 + TypeScript 5 + Prisma + Redis + Docker
> 
> **版本**: 2.0.0 | **最后更新**: 2025-05-15

---

## 目录

1. [项目概述](#1-项目概述)
2. [技术栈](#2-技术栈)
3. [目录结构](#3-目录结构)
4. [快速开始](#4-快速开始)
5. [核心架构](#5-核心架构)
6. [依赖注入](#6-依赖注入)
7. [API 参考](#7-api-参考)
8. [数据库设计](#8-数据库设计)
9. [认证与授权](#9-认证与授权)
10. [国际化 (i18n)](#10-国际化-i18n)
11. [API 版本控制](#11-api-版本控制)
12. [缓存策略](#12-缓存策略)
13. [监控与指标](#13-监控与指标)
14. [事件总线](#14-事件总线)
15. [韧性模式](#15-韧性模式)
16. [事务管理](#16-事务管理)
17. [优雅关机](#17-优雅关机)
18. [容器化部署](#18-容器化部署)
19. [Kubernetes 部署](#19-kubernetes-部署)
20. [CI/CD 流水线](#20-cicd-流水线)
21. [测试指南](#21-测试指南)
22. [开发规范](#22-开发规范)
23. [迁移指南](#23-迁移指南)

---

## 1. 项目概述

### 1.1 框架特点

基于 **2025-2026 最新最佳实践** 构建的企业级 Node.js 后端框架：

| 特性 | 描述 | 最佳实践来源 |
|------|------|-------------|
| **Clean Architecture** | 六边形/洋葱架构，依赖规则严格向内 | Node.js Clean Architecture 2026 |
| **TypeScript 5** | 完整类型安全，strict 模式 | TypeScript Best Practices |
| **Express 5** | Async/await 原生支持，中间件优化 | Express 5 Advanced Patterns |
| **多级缓存** | L1 内存 + L2 Redis，Cache-Aside 模式 | Redis Caching Patterns 2025 |
| **韧性设计** | 断路器 + 重试机制 + 优雅关机 | Circuit Breaker & Retry Patterns |
| **统一响应** | RESTful 规范，标准化错误格式 | API Design Best Practices 2025 |
| **容器化** | Docker + Kubernetes + GitHub Actions | DevOps Best Practices |

### 1.2 核心改进 (v2.0)

```
v1.0 → v2.0 核心改进
├── 架构升级
│   ├── Clean Architecture 目录重构
│   ├── 依赖注入容器
│   └── 领域驱动设计支持
├── 韧性增强
│   ├── 断路器模式 (Circuit Breaker)
│   ├── 智能重试 (Exponential Backoff + Jitter)
│   ├── 优雅关机 (Graceful Shutdown)
│   └── 事务管理 (Transaction Manager)
├── API 增强
│   ├── 游标分页 (Cursor Pagination)
│   ├── 统一响应包装器
│   └── Link Header 分页
└── 性能优化
    ├── 多级缓存策略
    ├── 数据库连接池
    └── 响应压缩优化
```

---

## 2. 技术栈

### 2.1 核心技术

| 技术 | 版本 | 用途 | 备注 |
|------|------|------|------|
| Node.js | ≥20.0.0 | 运行时环境 | 支持 ES2024 |
| TypeScript | 5.x | 类型安全 | strict 模式 |
| Express | 5.x | Web 框架 | 原生 async 支持 |
| Prisma | 6.x | ORM | 类型安全查询 |
| Redis | 7.x | 缓存/队列 | 持久化支持 |
| PostgreSQL | 16.x | 主数据库 | 推荐生产环境 |

### 2.2 依赖库

| 类别 | 库 | 版本 | 用途 |
|------|-----|------|------|
| **安全** | helmet | ^8.1.0 | 安全响应头 |
| | bcrypt | ^5.1.1 | 密码哈希 |
| | jsonwebtoken | ^9.0.2 | JWT 认证 |
| **验证** | zod | ^3.25.0 | Schema 验证 |
| **缓存** | ioredis | ^5.6.1 | Redis 客户端 |
| **日志** | pino | ^9.8.0 | 高性能日志 |
| **文档** | swagger-jsdoc | ^6.2.8 | API 文档 |

---

## 3. 目录结构

### 3.1 Clean Architecture 目录

```
express_promise_frawork/
├── src/
│   ├── main/                         # 应用入口
│   │   ├── app.ts                   # 应用初始化
│   │   └── server.ts                # 服务器启动
│   │
│   ├── domain/                       # 🏛️ 领域层 (核心业务规则)
│   │   ├── entities/                # 实体定义
│   │   │   └── User.ts
│   │   ├── value-objects/           # 值对象
│   │   │   └── Email.ts
│   │   ├── repositories/           # 仓储接口
│   │   │   └── IUserRepository.ts
│   │   └── services/                # 领域服务
│   │       └── UserDomainService.ts
│   │
│   ├── application/                  # 🎯 应用层 (用例)
│   │   ├── use-cases/              # 用例
│   │   │   ├── RegisterUser.ts
│   │   │   └── LoginUser.ts
│   │   ├── ports/                  # 端口接口 (Inbound/Outbound)
│   │   │   ├── inbound/
│   │   │   └── outbound/
│   │   └── dto/                    # 数据传输对象
│   │
│   ├── infrastructure/               # 🏗️ 基础设施层
│   │   ├── persistence/            # 持久化实现
│   │   │   ├── prisma/
│   │   │   └── repositories/
│   │   ├── cache/                  # 缓存实现
│   │   ├── messaging/              # 消息队列
│   │   └── external/               # 外部服务
│   │
│   ├── interfaces/                   # 🔌 接口适配器层
│   │   ├── http/
│   │   │   ├── controllers/
│   │   │   ├── middleware/
│   │   │   └── routes/
│   │   ├── graphql/
│   │   └── workers/
│   │
│   ├── shared/                       # 📦 共享模块
│   │   ├── config/
│   │   │   └── env.ts
│   │   └── core/
│   │       ├── di/                 # 依赖注入
│   │       ├── resilience/         # 韧性模式
│   │       ├── pagination/         # 分页
│   │       ├── graceful-shutdown/  # 优雅关机
│   │       ├── database/           # 数据库
│   │       └── ... (其他模块)
│   │
│   └── modules/                      # 📁 业务模块 (传统结构兼容)
│       ├── auth/
│       └── user/
│
├── prisma/
│   └── schema.prisma
├── kubernetes/
├── docs/
│   └── DEVELOPMENT.md               # 本文档
└── tests/
```

### 3.2 依赖规则

```
依赖方向 (必须严格向内)

   ┌─────────────────────────────────────────────────────┐
   │                                                     │
   │    interfaces ──────────────► application           │
   │         │                         │               │
   │         │                         ▼               │
   │         │                   ┌───────────┐         │
   │         │                   │  domain   │         │
   │         │                   │  (核心)   │         │
   │         │                   └───────────┘         │
   │         │                         ▲               │
   │         │                         │               │
   │         └────────────────────► application         │
   │                              (使用领域接口)        │
   │                                     │               │
   │                                     ▼               │
   │                           ┌───────────────────┐    │
   │                           │ infrastructure    │    │
   │                           │ (实现领域接口)    │    │
   │                           └───────────────────┘    │
   │                                                     │
   └─────────────────────────────────────────────────────┘

规则：
✓ interfaces 可依赖 application
✓ application 可依赖 domain (仅接口)
✓ infrastructure 实现 domain/application 的接口
✗ domain 不可依赖任何外部模块
✗ 不可逆向依赖
```

---

## 4. 快速开始

### 4.1 环境要求

```bash
# Node.js
node --version  # >= 20.0.0

# pnpm
pnpm --version  # >= 8.0.0

# Docker (可选)
docker --version
docker-compose --version
```

### 4.2 本地开发

```bash
# 1. 克隆项目
git clone <repository-url>
cd express_promise_frawork

# 2. 安装依赖
pnpm install

# 3. 配置环境变量
cp .env.example .env
# 编辑 .env 文件

# 4. 启动数据库 (Docker)
docker-compose up -d postgres redis

# 5. 生成 Prisma 客户端
pnpm db:generate

# 6. 运行数据库迁移
pnpm db:migrate

# 7. 启动开发服务器
pnpm dev

# 8. 访问 API
curl http://localhost:3000/api/v2/health
```

### 4.3 环境变量

```env
# ===========================================
# 应用配置
# ===========================================
NODE_ENV=development
PORT=3000
APP_NAME=Express Enterprise API
API_PREFIX=/api

# ===========================================
# 数据库配置
# ===========================================
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/express_api

# ===========================================
# Redis 配置
# ===========================================
REDIS_URL=redis://localhost:6379

# ===========================================
# JWT 配置
# ===========================================
JWT_SECRET=your-super-secret-key-min-32-chars
JWT_REFRESH_SECRET=your-refresh-secret-key
JWT_EXPIRES_IN=15m
JWT_REFRESH_EXPIRES_IN=7d

# ===========================================
# 日志配置
# ===========================================
LOG_LEVEL=debug
LOG_PRETTY=true
```

---

## 5. 核心架构

### 5.1 请求处理流程

```
请求流程 (最佳实践)

  ┌──────────┐
  │  Client  │
  └────┬─────┘
       │ HTTP Request
       ▼
  ┌─────────────────────────────────────────┐
  │         Security Middleware             │
  │  • Helmet (安全头)                      │
  │  • CORS (跨域)                          │
  │  • Rate Limiter (限流)                  │
  │  • Draining Check (关闭检查)            │
  └─────────────────────────────────────────┘
       │
       ▼
  ┌─────────────────────────────────────────┐
  │         Request Processing               │
  │  • Compression (压缩)                   │
  │  • JSON Parse (解析)                    │
  │  • Request ID (请求追踪)                │
  │  • i18n (国际化)                        │
  │  • Metrics (指标收集)                   │
  └─────────────────────────────────────────┘
       │
       ▼
  ┌─────────────────────────────────────────┐
  │         Route Handler                    │
  │  • Version Detector (版本检测)           │
  │  • Validation (验证)                    │
  │  • Authentication (认证)                │
  │  • Authorization (授权)                 │
  └─────────────────────────────────────────┘
       │
       ▼
  ┌─────────────────────────────────────────┐
  │         Application Layer                │
  │  • Use Case 执行                         │
  │  • Transaction (事务)                    │
  │  • Cache (缓存)                          │
  │  • Event Publish (事件发布)              │
  └─────────────────────────────────────────┘
       │
       ▼
  ┌─────────────────────────────────────────┐
  │         Infrastructure Layer             │
  │  • Repository (仓储)                     │
  │  • External Services (外部服务)          │
  │  • Circuit Breaker (断路器)              │
  └─────────────────────────────────────────┘
       │
       ▼
  ┌─────────────────────────────────────────┐
  │         Response                        │
  │  • Unified Format (统一格式)             │
  │  • Error Handler (错误处理)              │
  └─────────────────────────────────────────┘
```

### 5.2 错误处理架构

```typescript
// 错误分类 (基于最佳实践)

// 1. 操作错误 (Operational Errors) - 可预期
class AppError extends Error {
  constructor(
    message: string,
    public code: string,
    public statusCode: number = 500,
    public isOperational: boolean = true
  ) {
    super(message);
    Error.captureStackTrace(this, this.constructor);
  }
}

// 2. 具体错误类型
class ValidationError extends AppError {
  constructor(message: string, public details?: any[]) {
    super(message, 'VALIDATION_ERROR', 400);
  }
}

class UnauthorizedError extends AppError {
  constructor(message = 'Unauthorized') {
    super(message, 'UNAUTHORIZED', 401);
  }
}

class ForbiddenError extends AppError {
  constructor(message = 'Access denied') {
    super(message, 'FORBIDDEN', 403);
  }
}

class NotFoundError extends AppError {
  constructor(resource = 'Resource') {
    super(`${resource} not found`, 'NOT_FOUND', 404);
  }
}

class ConflictError extends AppError {
  constructor(message = 'Resource conflict') {
    super(message, 'CONFLICT', 409);
  }
}

class RateLimitError extends AppError {
  constructor(retryAfter?: number) {
    super('Too many requests', 'RATE_LIMIT_EXCEEDED', 429);
    this.retryAfter = retryAfter;
  }
}
```

### 5.3 统一响应格式

```typescript
// 成功响应
{
  "success": true,
  "data": { ... },
  "meta": {
    "timestamp": "2025-05-15T10:30:00.000Z",
    "requestId": "uuid",
    "pagination": { ... }
  }
}

// 错误响应
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Validation failed",
    "details": [
      { "field": "email", "code": "INVALID_FORMAT", "message": "Invalid email format" }
    ]
  },
  "meta": {
    "timestamp": "2025-05-15T10:30:00.000Z",
    "requestId": "uuid"
  }
}
```

---

## 6. 依赖注入

### 6.1 DI 容器

基于 **TypeScript DI 最佳实践** 的轻量级容器：

```typescript
// src/shared/core/di/container.ts

import { container, createInjectionToken, inject } from './container.js';

// 定义 Token
const USER_REPOSITORY = createInjectionToken<IUserRepository>('UserRepository');
const EMAIL_SERVICE = createInjectionToken<IEmailService>('EmailService');

// 注册依赖
container.registerSingleton(USER_REPOSITORY, () => new PrismaUserRepository());
container.registerTransient(EMAIL_SERVICE, () => new SendGridEmailService());

// 使用
class UserService {
  constructor(
    @inject(USER_REPOSITORY) private userRepo: IUserRepository,
    @inject(EMAIL_SERVICE) private emailService: IEmailService
  ) {}

  async createUser(data: CreateUserDTO): Promise<User> {
    const user = await this.userRepo.create(data);
    await this.emailService.sendWelcome(user.email);
    return user;
  }
}
```

### 6.2 生命周期

| 生命周期 | 说明 | 使用场景 |
|----------|------|----------|
| `singleton` | 全局单例 | 数据库连接、配置 |
| `transient` | 每次创建新实例 | DTO、ViewModel |
| `request` | 每个请求单例 | 用户上下文、日志上下文 |

---

## 7. API 参考

### 7.1 健康检查端点

| 端点 | 方法 | 说明 |
|------|------|------|
| `/ping` | GET | 简单 ping |
| `/health` | GET | 基础健康检查 |
| `/health/detailed` | GET | 详细健康检查 |
| `/ready` | GET | K8s 就绪探针 |
| `/live` | GET | K8s 存活探针 |

### 7.2 认证 API

```typescript
// POST /api/v2/auth/register
// POST /api/v2/auth/login
// POST /api/v2/auth/refresh
// POST /api/v2/auth/logout
// POST /api/v2/auth/forgot-password
// POST /api/v2/auth/reset-password
```

### 7.3 用户 API

```typescript
// GET    /api/v2/users              # 列表 (分页)
// GET    /api/v2/users/:id          # 详情
// POST   /api/v2/users              # 创建
// PATCH  /api/v2/users/:id          # 更新
// DELETE /api/v2/users/:id          # 删除
```

---

## 8. 数据库设计

### 8.1 Prisma Schema

```prisma
// prisma/schema.prisma

generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

model User {
  id            String    @id @default(cuid())
  email         String    @unique
  username      String    @unique
  password      String
  role          UserRole  @default(USER)
  status        UserStatus @default(ACTIVE)
  createdAt     DateTime  @default(now())
  updatedAt     DateTime  @updatedAt
  deletedAt     DateTime?

  @@index([email])
  @@index([status])
  @@map("users")
}

enum UserRole {
  USER
  ADMIN
  SUPER_ADMIN
}

enum UserStatus {
  ACTIVE
  INACTIVE
  BANNED
  PENDING
}
```

### 8.2 连接池配置

```typescript
// 环境变量
DATABASE_URL="postgresql://user:pass@host:5432/db?schema=public&connection_limit=10&pool_timeout=10"
```

---

## 9. 认证与授权

### 9.1 JWT 认证流程

```
认证流程 (最佳实践)

  ┌──────────┐
  │  Login   │
  └────┬─────┘
       │
       ▼
  ┌─────────────────────────────────────────┐
  │  1. 验证凭据 (bcrypt)                    │
  │  2. 生成 Access Token (15min)           │
  │  3. 生成 Refresh Token (7d)             │
  │  4. 存储 Refresh Token Hash             │
  │  5. 返回 tokens                          │
  └─────────────────────────────────────────┘
       │
       ▼
  ┌─────────────────────────────────────────┐
  │  Access Token Payload:                  │
  │  {                                     │
  │    sub: userId,                        │
  │    email,                              │
  │    role,                               │
  │    iat,                                │
  │    exp (15min)                         │
  │  }                                     │
  └─────────────────────────────────────────┘
```

### 9.2 RBAC 权限控制

```typescript
// 角色层级
const ROLES = {
  SUPER_ADMIN: ['*'],                    // 所有权限
  ADMIN: ['users:*', 'settings:read'],  // 管理员
  USER: ['profile:*', 'orders:read'],    // 普通用户
};

// 使用
router.delete('/users/:id',
  authenticate,
  authorize('ADMIN', 'SUPER_ADMIN'),
  userController.delete
);
```

---

## 10. 国际化 (i18n)

### 10.1 支持语言

| 代码 | 语言 | 原生名称 |
|------|------|----------|
| en | 英语 | English |
| zh-CN | 简体中文 | 简体中文 |
| zh-TW | 繁体中文 | 繁體中文 |
| ja | 日语 | 日本語 |
| ko | 韩语 | 한국어 |
| es | 西班牙语 | Español |
| fr | 法语 | Français |
| de | 德语 | Deutsch |

### 10.2 使用方式

```typescript
// 简单翻译
t('errors.notFound');

// 带变量
t('validation.minLength', { field: '用户名', min: 4 });

// 语言检测优先级
// 1. URL query: ?locale=zh-CN
// 2. Accept-Language header
// 3. 用户偏好设置
// 4. 默认: en
```

---

## 11. API 版本控制

### 11.1 版本策略

```typescript
// 三种版本控制方式

// 1. URL 路径 (推荐)
GET /api/v1/users
GET /api/v2/users

// 2. Query 参数
GET /api/users?version=2

// 3. Header
Accept: application/vnd.api.v2+json
```

### 11.2 废弃警告

```typescript
// 响应头
Deprecation: true
Sunset: Sat, 31 Dec 2025 23:59:59 GMT
Link: <http://api.example.com/v2/users>; rel="successor-version"
Warning: 299 - "This API version is deprecated"
```

---

## 12. 缓存策略

### 12.1 多级缓存架构

```
缓存层次 (Cache Hierarchy)

┌─────────────────────────────────────────────────────────────┐
│                                                              │
│   请求 ──► L1 内存缓存 ──► L2 Redis ──► 数据库              │
│                    │                 │                      │
│              • 进程内              • 分布式                 │
│              • 毫秒响应             • 微秒响应              │
│              • TTL: 30s-5min        • TTL: 5min-24h        │
│                                                              │
└─────────────────────────────────────────────────────────────┘

缓存模式 (基于 Redis Best Practices 2025)

1. Cache-Aside (旁路缓存) - 最常用
   读: app → cache (miss) → db → cache
   写: app → db → invalidate cache

2. Read-Through (读穿透)
   读: app → cache → auto-load-from-db

3. Write-Through (写穿透)
   写: app → cache → sync-to-db
```

### 12.2 缓存 API

```typescript
// 基础操作
await cache.set('user:123', userData, { ttl: 300 });
const user = await cache.get('user:123');
await cache.del('user:123');

// 获取或设置
const user = await cache.getOrSet(
  'user:123',
  () => prisma.user.findUnique({ where: { id: '123' } }),
  { ttl: 300 }
);

// 批量操作
await cache.mset({ 'key1': val1, 'key2': val2 }, 600);
const results = await cache.mget(['key1', 'key2']);

// 模式删除
await cache.delByPattern('user:*');
```

### 12.3 分布式锁

```typescript
// 获取锁
const lock = await cache.withLock('resource:operation', async () => {
  // 原子操作
});
```

---

## 13. 监控与指标

### 13.1 Prometheus 指标

```yaml
# 指标端点
GET /api/v2/metrics

# 指标类型
http_requests_total          # Counter - 请求总数
http_request_duration_seconds # Histogram - 请求延迟
http_active_requests         # Gauge - 活跃请求
db_queries_total             # Counter - 数据库查询
cache_hits_total             # Counter - 缓存命中
errors_total                 # Counter - 错误总数
```

### 13.2 健康检查

```typescript
// 详细健康检查响应
{
  "health": {
    "status": "healthy",
    "checks": {
      "database": { "status": "up", "latency": 5 },
      "redis": { "status": "up", "latency": 2 },
      "memory": { "status": "ok", "used": "256MB" }
    }
  }
}
```

---

## 14. 事件总线

### 14.1 发布/订阅

```typescript
import { eventBus, DomainEvents } from './event-bus.js';

// 订阅
eventBus.subscribe(DomainEvents.USER_CREATED, async (payload, meta) => {
  await sendWelcomeEmail(payload.email);
});

// 发布
await eventBus.publish({
  eventType: DomainEvents.USER_CREATED,
  payload: { id: '123', email: 'user@example.com' }
});
```

### 14.2 预定义事件

```typescript
DomainEvents = {
  // 用户
  'user.created', 'user.updated', 'user.deleted',
  // 认证
  'auth.login', 'auth.logout', 'auth.password_changed',
  // 订单
  'order.created', 'order.completed', 'order.cancelled',
  // 系统
  'system.error', 'system.rate_limit_exceeded'
}
```

---

## 15. 韧性模式

### 15.1 断路器模式

基于 **Production Circuit Breaker Patterns**：

```typescript
// src/shared/core/resilience/circuit-breaker.ts

import { getCircuitBreaker, CircuitState } from './resilience/circuit-breaker.js';

// 获取或创建断路器
const breaker = getCircuitBreaker('external-api', {
  failureThreshold: 5,    // 失败 5 次后打开
  successThreshold: 2,   // 半开后成功 2 次关闭
  timeout: 60000,        // 60 秒超时
  resetTimeout: 30000,   // 30 秒后尝试重置
});

// 使用
try {
  const result = await breaker.execute(() => externalService.fetch());
} catch (error) {
  if (error instanceof CircuitBreakerOpenError) {
    // 断路器打开，使用降级策略
    return fallback();
  }
}
```

### 15.2 断路器状态机

```
    ┌──────────────────────────────────────────────────┐
    │                                                  │
    │  ┌─────────┐   failure >= threshold   ┌───────┐ │
    │  │ CLOSED  │ ──────────────────────►  │ OPEN  │ │
    │  │ (正常)  │ ◄───────────────────────  │(熔断) │ │
    │  └─────────┘   success >= threshold   └───────┘ │
    │      ▲                                  │        │
    │      │                                  │ reset  │
    │      │                                  │ timeout│
    │      │      ┌─────────────┐            │        │
    │      └──────│ HALF_OPEN   │────────────┘        │
    │             │  (半开)     │                      │
    │             └─────────────┘                      │
    │                                                  │
    └──────────────────────────────────────────────────┘

状态说明:
• CLOSED: 正常状态，所有请求通过
• OPEN: 熔断状态，所有请求立即失败
• HALF_OPEN: 半开状态，允许部分请求通过测试恢复
```

### 15.3 重试机制

基于 **Exponential Backoff + Jitter**：

```typescript
// src/shared/core/resilience/retry.ts

import { retry, RetryStrategies, isTransientError } from './resilience/retry.js';

// 使用预定义策略
await retry(
  () => apiCall(),
  RetryStrategies.standard
);

// 自定义配置
await retry(
  () => apiCall(),
  {
    maxAttempts: 5,
    initialDelay: 1000,
    maxDelay: 30000,
    factor: 2,
    jitter: 0.2,                    // 抖动因子
    shouldRetry: isTransientError, // 只重试瞬态错误
    onRetry: (attempt, error, delay) => {
      logger.warn({ attempt, delay }, 'Retrying...');
    }
  }
);
```

### 15.4 重试策略对比

| 策略 | 适用场景 | maxAttempts | initialDelay | jitter |
|------|----------|-------------|--------------|--------|
| `fast` | 网络抖动 | 3 | 100ms | 0.1 |
| `standard` | 大多数情况 | 3 | 1000ms | 0.2 |
| `slow` | 外部服务 | 5 | 2000ms | 0.3 |
| `transientOnly` | 只重试瞬态错误 | 3 | 1000ms | 0.1 |

### 15.5 错误分类

```typescript
// 瞬态错误 (应重试)
isTransientError(error) {
  return (
    error.code === 'ECONNRESET' ||   // 网络错误
    error.code === 'ETIMEDOUT' ||
    error.status === 429 ||           // 限流
    error.status >= 500               // 服务器错误
  );
}

// 永久错误 (不应重试)
isPermanentError(error) {
  return (
    error.status === 400 ||           // 客户端错误
    error.status === 401 ||           // 认证错误
    error.status === 403 ||          // 权限错误
    error.status === 404              // 资源不存在
  );
}
```

---

## 16. 事务管理

### 16.1 事务管理器

```typescript
// src/shared/core/database/transaction-manager.ts

import { withTransaction, withOptimisticLock } from './database/transaction-manager.js';

// 基础事务
const result = await withTransaction(prisma, async (tx) => {
  const user = await tx.user.create({ data: userData });
  await tx.account.create({ data: { userId: user.id, ... } });
  return user;
});

// 乐观锁 (自动重试)
const result = await withOptimisticLock(prisma, async (tx) => {
  const user = await tx.user.update({
    where: { id },
    data: { balance: { decrement: amount } },
  });
  return user;
}, { maxRetries: 3, baseDelay: 100 });
```

### 16.2 隔离级别

```typescript
await withTransaction(prisma, async (tx) => {
  // ...
}, {
  isolationLevel: 'Serializable',  // 最高隔离级别
  timeout: 30000,
  maxWait: 5000
});
```

---

## 17. 优雅关机

### 17.1 关机流程

```
优雅关机流程 (Graceful Shutdown)

信号触发 (SIGTERM / SIGINT)
        │
        ▼
┌─────────────────────────────────────────┐
│  Phase 1: 准备关闭                       │
│  • 设置 draining 标志                    │
│  • 调用 onBeforeShutdown 回调            │
└─────────────────────────────────────────┘
        │
        ▼
┌─────────────────────────────────────────┐
│  Phase 2: 停止接收新连接                  │
│  • server.close()                       │
│  • 拒绝新请求 (返回 503)                 │
└─────────────────────────────────────────┘
        │
        ▼
┌─────────────────────────────────────────┐
│  Phase 3: 等待进行中的请求                │
│  • 监控活跃连接数                        │
│  • 等待所有请求完成                      │
│  • 最大等待时间: 30s                     │
└─────────────────────────────────────────┘
        │
        ▼
┌─────────────────────────────────────────┐
│  Phase 4: 清理资源                       │
│  • 关闭数据库连接                        │
│  • 关闭 Redis 连接                       │
│  • 清理缓存                              │
│  • 调用 onShutdown 回调                  │
└─────────────────────────────────────────┘
        │
        ▼
      退出进程
```

### 17.2 使用方式

```typescript
// src/main/app.ts

import { setupGracefulShutdown } from './shared/core/graceful-shutdown/shutdown.js';

setupGracefulShutdown({
  server,
  timeout: 30000,           // 30 秒超时
  onBeforeShutdown: async () => {
    // 发送关闭通知等
  },
  onShutdown: async () => {
    // 清理自定义资源
  },
  verbose: true
});
```

### 17.3 关闭状态检查

```typescript
import { drainingMiddleware, isShuttingDown } from './graceful-shutdown/shutdown.js';

// 中间件: 自动返回 503
app.use(drainingMiddleware);

// 手动检查
if (isShuttingDown()) {
  // 跳过非必要操作
}
```

---

## 18. 容器化部署

### 18.1 Dockerfile (多阶段构建)

```dockerfile
# ===========================================
# Stage 1: Builder
# ===========================================
FROM node:20-alpine AS builder

WORKDIR /app
COPY package*.json ./
RUN npm ci --only=production=false

COPY . .
RUN npx prisma generate
RUN npm run build

# ===========================================
# Stage 2: Production
# ===========================================
FROM node:20-alpine AS production

WORKDIR /app

# 安全: 创建非 root 用户
RUN addgroup -g 1001 -S nodejs && \
    adduser -S nodejs -u 1001

COPY package*.json ./
RUN npm ci --only=production && npm cache clean --force

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/prisma ./prisma

RUN chown -R nodejs:nodejs /app
USER nodejs

# 健康检查
HEALTHCHECK --interval=30s --timeout=10s --start-period=5s --retries=3 \
    CMD wget --no-verbose --tries=1 --spider http://localhost:3000/health || exit 1

ENV NODE_ENV=production PORT=3000
EXPOSE 3000
CMD ["node", "dist/main/server.js"]
```

### 18.2 Docker Compose

```yaml
# docker-compose.yml (精选)
services:
  api:
    build: .
    ports: ["3000:3000"]
    environment:
      - NODE_ENV=production
      - DATABASE_URL=${DATABASE_URL}
      - REDIS_URL=redis://redis:6379
    depends_on:
      postgres:
        condition: service_healthy
      redis:
        condition: service_healthy
    healthcheck:
      test: ["CMD", "wget", "--no-verbose", "--tries=1", "--spider", "http://localhost:3000/health"]
      interval: 30s
      timeout: 10s
      retries: 3

  postgres:
    image: postgres:16-alpine
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U postgres"]
      interval: 10s
      timeout: 5s
      retries: 5

  redis:
    image: redis:7-alpine
    command: redis-server --appendonly yes --maxmemory 256mb --maxmemory-policy allkeys-lru
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 10s
      timeout: 5s
      retries: 5
```

### 18.3 启动命令

```bash
# 基础启动
docker-compose up -d api postgres redis

# 包含监控
docker-compose --profile monitoring up -d

# 查看日志
docker-compose logs -f api
```

---

## 19. Kubernetes 部署

### 19.1 部署清单

```yaml
# kubernetes/deployment.yaml (精简版)
apiVersion: apps/v1
kind: Deployment
metadata:
  name: express-api
spec:
  replicas: 3
  selector:
    matchLabels:
      app: express-api
  template:
    spec:
      containers:
        - name: api
          image: express-api:latest
          ports:
            - containerPort: 3000
          resources:
            requests:
              memory: "256Mi"
              cpu: "250m"
            limits:
              memory: "1Gi"
              cpu: "1000m"
          livenessProbe:
            httpGet:
              path: /live
              port: 3000
            initialDelaySeconds: 10
            periodSeconds: 30
          readinessProbe:
            httpGet:
              path: /ready
              port: 3000
            initialDelaySeconds: 5
            periodSeconds: 10
---
apiVersion: v1
kind: Service
metadata:
  name: express-api
spec:
  selector:
    app: express-api
  ports:
    - port: 80
      targetPort: 3000
---
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: express-api
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: express-api
  minReplicas: 2
  maxReplicas: 10
  metrics:
    - type: Resource
      resource:
        name: cpu
        target:
          type: Utilization
          averageUtilization: 70
```

---

## 20. CI/CD 流水线

### 20.1 GitHub Actions

```yaml
# .github/workflows/ci.yml
name: CI/CD Pipeline

on:
  push:
    branches: [main, develop]
  pull_request:
    branches: [main]

jobs:
  test:
    runs-on: ubuntu-latest
    services:
      postgres:
        image: postgres:16
        env:
          POSTGRES_PASSWORD: postgres
          POSTGRES_DB: test_db

    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '20'
          cache: 'pnpm'
      
      - name: Install
        run: pnpm install --frozen-lockfile
      
      - name: Lint
        run: pnpm lint
      
      - name: Type Check
        run: pnpm check
      
      - name: Test
        run: pnpm test
        env:
          DATABASE_URL: postgresql://postgres:postgres@localhost:5432/test_db

  build-and-push:
    needs: test
    if: github.event_name == 'push'
    runs-on: ubuntu-latest
    
    steps:
      - uses: actions/checkout@v4
      
      - name: Build and Push
        uses: docker/build-push-action@v5
        with:
          context: .
          push: true
          tags: ${{ secrets.DOCKER_HUB_USERNAME }}/express-api:${{ github.sha }}

  deploy:
    needs: build-and-push
    if: github.ref == 'refs/heads/main'
    runs-on: ubuntu-latest
    
    steps:
      - name: Deploy to Kubernetes
        uses: azure/k8s-deploy@v4
        with:
          manifests: kubernetes/deployment.yaml
          images: ${{ secrets.DOCKER_HUB_USERNAME }}/express-api:${{ github.sha }}
```

---

## 21. 测试指南

### 21.1 测试金字塔

```
测试金字塔 (基于 Clean Architecture)

        ▲
       /E\         E2E 测试 (~10%)
      /2nd \
     /──────\      集成测试 (~20%)
    /  Int   \
   /──────────\    应用层测试 (~30%)
  /  Unit/Use  \
 /──────────────\  单元测试 (~40%)
/   Domain       \
──────────────────

规则:
• 单元测试: 纯函数，无 I/O，毫秒级
• 应用层测试: 使用 Fake 实现，无需 Mock
• 集成测试: 连接真实数据库
• E2E 测试: 通过 HTTP API 测试
```

### 21.2 单元测试

```typescript
// tests/unit/user.service.test.ts
import { describe, it, expect, vi } from 'vitest';
import { UserService } from '../../application/use-cases/UserService';

vi.mock('../../infrastructure/persistence/prismaUserRepository');

describe('UserService', () => {
  describe('register', () => {
    it('should create user with hashed password', async () => {
      // Arrange
      const service = new UserService(userRepo, emailService);
      
      // Act
      const user = await service.register({
        email: 'test@example.com',
        password: 'SecurePass123!',
        username: 'testuser'
      });
      
      // Assert
      expect(user.password).not.toBe('SecurePass123!');
      expect(await bcrypt.compare('SecurePass123!', user.password)).toBe(true);
    });
  });
});
```

### 21.3 集成测试

```typescript
// tests/integration/auth.test.ts
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../../main/app';

describe('Auth API', () => {
  let app: Express.Application;

  beforeAll(async () => {
    app = await createApp();
  });

  it('POST /api/v2/auth/register', async () => {
    const response = await request(app)
      .post('/api/v2/auth/register')
      .send({
        email: 'newuser@example.com',
        password: 'SecurePass123!',
        username: 'newuser'
      });

    expect(response.status).toBe(201);
    expect(response.body.success).toBe(true);
  });
});
```

---

## 22. 开发规范

### 22.1 代码风格

```json
// .eslintrc.json
{
  "extends": [
    "eslint:recommended",
    "plugin:@typescript-eslint/recommended"
  ],
  "rules": {
    "@typescript-eslint/no-unused-vars": ["error", { "argsIgnorePattern": "^_" }],
    "@typescript-eslint/explicit-function-return-type": "off",
    "no-console": ["warn", { "allow": ["warn", "error"] }]
  }
}
```

### 22.2 Git 提交规范

```
<type>(<scope>): <subject>

# 类型
feat:     新功能
fix:      Bug 修复
docs:     文档更新
style:    代码格式
refactor: 重构
test:     测试
chore:    构建/工具

# 示例
feat(auth): add password reset functionality

- Add forgotPassword endpoint
- Add resetPassword endpoint
- Add email service integration

Closes #123
```

### 22.3 命名规范

| 类型 | 规范 | 示例 |
|------|------|------|
| 文件 | kebab-case | `user-service.ts` |
| 类 | PascalCase | `UserService` |
| 函数 | camelCase | `getUserById` |
| 常量 | SCREAMING_SNAKE | `MAX_RETRY_COUNT` |
| 接口 | PascalCase + I 前缀 | `IUserRepository` |
| 类型 | PascalCase | `UserDTO` |

---

## 23. 迁移指南

### 23.1 v1 → v2 迁移

```typescript
// 1. 目录结构变更
// 旧: src/modules/user/user.service.ts
// 新: src/application/use-cases/user/CreateUser.ts

// 2. 错误处理变更
// 旧: throw new Error('Not found');
// 新: throw new NotFoundError('User');

// 3. 响应格式变更
// 旧: res.json({ user })
// 新: ok(res, user)

// 4. 添加新模块
// - 依赖注入 (di/container.ts)
// - 断路器 (resilience/circuit-breaker.ts)
// - 重试机制 (resilience/retry.ts)
// - 优雅关机 (graceful-shutdown/shutdown.ts)
// - 游标分页 (pagination/cursor-pagination.ts)
```

### 23.2 依赖安装

```bash
# 新增依赖
pnpm add pino pino-http

# 更新现有
pnpm update
```

---

## 附录

### A. NPM 脚本

| 脚本 | 说明 |
|------|------|
| `pnpm dev` | 开发服务器 |
| `pnpm build` | 构建生产版本 |
| `pnpm start` | 启动生产服务器 |
| `pnpm lint` | ESLint 检查 |
| `pnpm check` | TypeScript 检查 |
| `pnpm test` | 运行测试 |
| `pnpm test:watch` | 监听模式 |
| `pnpm test:coverage` | 覆盖率报告 |
| `pnpm db:generate` | 生成 Prisma 客户端 |
| `pnpm db:migrate` | 运行迁移 |
| `pnpm db:studio` | Prisma Studio |

### B. 环境变量模板

```env
# .env.example

# 应用
NODE_ENV=development
PORT=3000
APP_NAME=Express Enterprise API
API_PREFIX=/api

# 数据库
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/express_api

# Redis
REDIS_URL=redis://localhost:6379

# JWT
JWT_SECRET=your-secret-key-min-32-characters
JWT_REFRESH_SECRET=your-refresh-secret-key
JWT_EXPIRES_IN=15m
JWT_REFRESH_EXPIRES_IN=7d

# 日志
LOG_LEVEL=debug
LOG_PRETTY=true
```

### C. 快速参考卡

```
┌─────────────────────────────────────────────────────────────┐
│                    快速参考                                  │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│  启动开发:     pnpm dev                                    │
│  构建生产:     pnpm build                                  │
│  运行测试:     pnpm test                                   │
│  Docker:       docker-compose up -d api postgres redis      │
│                                                             │
│  API 端点:     http://localhost:3000/api/v2                │
│  健康检查:     http://localhost:3000/health                 │
│  API 文档:     http://localhost:3000/api/docs               │
│                                                             │
│  数据库迁移:   pnpm db:migrate                             │
│  重置数据库:   pnpm db:push                                │
│  Prisma Studio: pnpm db:studio                             │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

---

> **版权声明**: 本框架基于 MIT 许可证开源。
> 
> **参考来源**: 
> - Node.js Clean Architecture 2026
> - Express Best Practices 2025
> - Redis Caching Patterns
> - Circuit Breaker Pattern
> - API Design Best Practices 2025
