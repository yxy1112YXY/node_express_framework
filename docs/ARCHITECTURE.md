# 架构设计文档

## 一、设计原则

### 1.1 Clean Architecture

本框架采用 Clean Architecture 原则，实现关注点分离：

```
src/
├── main/                    # 应用入口
├── shared/                  # 🔴 核心层 (不依赖任何外部)
│   ├── config/             # 配置
│   ├── core/               # 核心基础设施
│   │   ├── errors/        # 错误体系
│   │   ├── middleware/    # 中间件
│   │   ├── response/      # 响应格式化
│   │   └── utils/         # 工具
│   ├── database/          # 数据库
│   └── types/             # 全局类型
│
└── modules/                # 🟡 功能层 (依赖核心层)
    ├── auth/
    ├── users/
    └── health/
```

**依赖规则**：
- 外层可以依赖内层
- 内层绝对不能依赖外层
- 核心层是纯 TypeScript，无任何框架依赖

### 1.2 Feature-Based 模块化

每个业务模块包含完整的功能：

```
modules/users/
├── __tests__/
├── dto/                    # 数据传输对象
│   └── index.ts           # 导出所有 DTO 和 Schema
├── users.controller.ts    # HTTP 处理
├── users.service.ts       # 业务逻辑
├── users.repository.ts    # 数据访问
└── users.router.ts        # 路由定义
```

### 1.3 分层职责

| 层级 | 文件 | 职责 | 示例 |
|------|------|------|------|
| **Controller** | `*.controller.ts` | HTTP 请求/响应 | 解析参数、调用 Service、格式化响应 |
| **Service** | `*.service.ts` | 业务逻辑 | 业务规则、事务、多个 Repository 组合 |
| **Repository** | `*.repository.ts` | 数据访问 | 数据库 CRUD 操作 |
| **DTO** | `dto/*.ts` | 数据传输 | 验证 Schema、类型定义 |

## 二、错误处理体系

### 2.1 错误码设计

```
1000-1999  HTTP 通用错误
2000-2999  认证错误
3000-3999  资源错误
4000-4999  验证错误
5000-5999  业务逻辑错误
6000-6999  数据库错误
```

### 2.2 错误类层次

```
AppError (基类)
├── ClientError
│   ├── BadRequestError
│   ├── UnauthorizedError
│   ├── ForbiddenError
│   ├── NotFoundError
│   └── ValidationError
└── ServerError
    └── InternalServerError
```

### 2.3 错误处理流程

```
1. Service/Repository 抛出 AppError
2. Controller 使用 asyncHandler 捕获
3. Express 错误中间件统一处理
4. 返回统一格式的 JSON 响应
```

## 三、响应格式化

### 3.1 成功响应

```typescript
// 简单成功
res.ok({ id: '123', name: '张三' }, '获取成功');

// 创建成功
res.created({ id: '123' }, '创建成功');

// 分页响应
res.paginated(users, { page: 1, pageSize: 20, total: 100 });
```

### 3.2 错误响应

```json
{
  "success": false,
  "error": {
    "code": "USER_NOT_FOUND",
    "message": "用户不存在",
    "requestId": "req_abc123",
    "details": {}
  }
}
```

## 四、安全设计

### 4.1 认证流程

```
1. 用户登录 → Service 验证密码
2. 生成 Access Token (短期) + Refresh Token (长期)
3. Access Token 存储在内存/状态
4. Refresh Token 可选存储在 HttpOnly Cookie
5. Token 过期时使用 Refresh Token 换取新 Token
```

### 4.2 授权层级

```
authenticate()      → 验证 Token
authorize(ADMIN)     → 验证角色
```

### 4.3 安全中间件

| 中间件 | 作用 |
|--------|------|
| Helmet | 安全响应头 |
| CORS | 跨域控制 |
| Rate Limiter | 请求限流 |
| 验证中间件 | 输入验证 |
| 密码加密 | bcrypt |

## 五、日志策略

### 5.1 Pino 日志

- **结构化 JSON** - 便于 ELK 解析
- **请求追踪** - requestId 贯穿整个请求生命周期
- **敏感信息脱敏** - 生产环境自动过滤密码、Token

### 5.2 日志级别

| 级别 | 使用场景 |
|------|----------|
| fatal | 不可恢复错误，程序即将退出 |
| error | 可处理的错误，如数据库连接失败 |
| warn | 警告信息，如慢查询 |
| info | 正常流程，如请求开始/结束 |
| debug | 调试信息，如 SQL 语句 |
| trace | 详细追踪 |

### 5.3 日志字段

```json
{
  "level": "info",
  "time": "2026-05-15T10:00:00.000Z",
  "requestId": "req_abc123",
  "method": "POST",
  "url": "/api/v1/users/login",
  "statusCode": 200,
  "responseTime": 45,
  "userId": "user_123",
  "msg": "Request completed"
}
```

## 六、数据库设计

### 6.1 Prisma ORM

- **类型安全** - 自动生成 TypeScript 类型
- **迁移管理** - 版本化数据库变更
- **可视化** - Prisma Studio 数据管理

### 6.2 Repository 模式

```typescript
class UserRepository {
  async findById(id: string): Promise<User | null> {
    return prisma.user.findUnique({ where: { id } });
  }
  
  async create(data: CreateUserInput): Promise<User> {
    return prisma.user.create({ data });
  }
}
```

## 七、测试策略

### 7.1 测试分层

```
单元测试 (Unit Tests)
  ↓
集成测试 (Integration Tests)
  ↓
端到端测试 (E2E Tests)
```

### 7.2 测试工具

| 工具 | 用途 |
|------|------|
| Vitest | 单元测试运行器 |
| Supertest | HTTP 集成测试 |
| @vitest/coverage-v8 | 覆盖率报告 |

### 7.3 测试示例

```typescript
describe('UserService', () => {
  it('should register a new user', async () => {
    const result = await service.register(input);
    expect(result).toHaveProperty('accessToken');
  });
});
```

## 八、性能优化

### 8.1 中间件顺序

```
1. Helmet (安全头)
2. CORS
3. Compression
4. Body Parser
5. Request ID
6. Rate Limiter
7. Routes
8. Error Handler
```

### 8.2 数据库优化

- 使用 `select` 限制返回字段
- 使用 `include` 避免 N+1 查询
- 添加适当索引
- 使用分页避免大数据量

### 8.3 缓存策略

```typescript
// Redis 缓存示例 (可选)
const cacheKey = `user:${userId}`;
const cached = await redis.get(cacheKey);
if (cached) return JSON.parse(cached);

const user = await repository.findById(userId);
await redis.setex(cacheKey, 3600, JSON.stringify(user));
return user;
```
