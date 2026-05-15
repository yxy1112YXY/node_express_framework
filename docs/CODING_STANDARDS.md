# ===========================================
# 开发规范与最佳实践
# ===========================================

## 一、代码组织

### 1.1 分层架构

```
src/
├── config/           # 配置层 - 环境变量、安全配置
├── modules/          # 业务模块 - 按领域组织
│   └── [domain]/     # 领域模块
│       ├── controller.ts    # 控制器 - HTTP 处理
│       ├── service.ts      # 服务层 - 业务逻辑
│       ├── repository.ts   # 仓储层 - 数据访问
│       ├── validation.ts   # 验证规则
│       └── types.ts        # 类型定义
├── common/          # 公共模块
│   ├── middlewares/ # 中间件
│   ├── utils/       # 工具函数
│   └── filters/     # 异常过滤器
├── routes/          # 路由配置
├── database/        # 数据库配置
└── types/           # 全局类型定义
```

### 1.2 模块结构原则

- **单一职责**：每个文件只做一件事
- **高内聚低耦合**：相关功能放在一起
- **依赖注入**：通过构造函数注入依赖

## 二、命名规范

### 2.1 文件命名

| 类型 | 规范 | 示例 |
|------|------|------|
| TypeScript 文件 | kebab-case | `user-service.ts` |
| 测试文件 | `*.test.ts` | `user-service.test.ts` |
| 类型定义 | `*.d.ts` | `express.d.ts` |

### 2.2 变量命名

```typescript
// 普通变量 - camelCase
const userName = '张三';
const isActive = true;
const userList = [];

// 常量 - UPPER_SNAKE_CASE
const MAX_RETRY_COUNT = 3;
const API_BASE_URL = '/api/v1';

// 类名 - PascalCase
class UserService {}
class AuthMiddleware {}

// 接口名 - PascalCase 或 I 前缀
interface UserResponse {}
interface IUserRepository {}

// 类型别名 - PascalCase
type UserId = string;
type UserCreateDto = {};

// 枚举 - PascalCase
enum UserStatus {
  Active = 'ACTIVE',
  Inactive = 'INACTIVE',
}
```

## 三、API 设计规范

### 3.1 URL 设计

```
GET    /users          # 获取用户列表
GET    /users/:id      # 获取单个用户
POST   /users          # 创建用户
PUT    /users/:id      # 更新用户 (完整)
PATCH  /users/:id      # 部分更新用户
DELETE /users/:id      # 删除用户
```

### 3.2 命名规则

- 使用名词复数形式
- 使用 kebab-case
- 层级嵌套不超过 3 层
- 版本控制：`/api/v1/`

### 3.3 响应格式

```typescript
// 成功
{
  "success": true,
  "data": { ... },
  "message": "操作成功",
  "meta": { ... }
}

// 失败
{
  "success": false,
  "error": {
    "code": "ERROR_CODE",
    "message": "错误信息",
    "details": { ... }
  }
}
```

### 3.4 HTTP 状态码

| 状态码 | 含义 | 使用场景 |
|--------|------|----------|
| 200 | OK | 成功获取/更新 |
| 201 | Created | 成功创建 |
| 204 | No Content | 成功删除 |
| 400 | Bad Request | 参数错误 |
| 401 | Unauthorized | 未认证 |
| 403 | Forbidden | 无权限 |
| 404 | Not Found | 资源不存在 |
| 409 | Conflict | 资源冲突 |
| 422 | Unprocessable Entity | 验证错误 |
| 429 | Too Many Requests | 限流 |
| 500 | Internal Server Error | 服务器错误 |

## 四、错误处理

### 4.1 错误分类

```typescript
// 业务错误 - 使用 AppError
throw new NotFoundError('用户不存在');
throw new ValidationError('邮箱格式错误');

// 系统错误 - 使用 console.error
console.error('Database connection failed:', error);
```

### 4.2 错误中间件

```typescript
// 统一错误处理
app.use(errorMiddleware);

// 不应该这样捕获
try {
  await saveUser();
} catch (error) {
  res.status(500).json({ error: error.message });
}
```

### 4.3 Prisma 错误处理

```typescript
// 使用错误码判断
if (error.code === 'P2002') {
  throw new ConflictError('该资源已存在');
}

if (error.code === 'P2025') {
  throw new NotFoundError('资源不存在');
}
```

## 五、数据库操作

### 5.1 查询优化

```typescript
// ✅ 正确：指定返回字段
const user = await prisma.user.findUnique({
  where: { id },
  select: { id: true, email: true, name: true },
});

// ❌ 错误：返回所有字段
const user = await prisma.user.findUnique({
  where: { id },
});
```

### 5.2 事务处理

```typescript
await prisma.$transaction(async (tx) => {
  const order = await tx.order.create({ data: orderData });
  await tx.product.update({ where: { id }, data: { stock: { decrement: 1 } } });
  return order;
});
```

### 5.3 分页查询

```typescript
const skip = (page - 1) * pageSize;
const [users, total] = await Promise.all([
  prisma.user.findMany({ skip, take: pageSize }),
  prisma.user.count(),
]);
```

## 六、安全最佳实践

### 6.1 密码处理

```typescript
// 使用 bcrypt
const hash = await bcrypt.hash(password, 12);

// 验证密码
const isValid = await bcrypt.compare(inputPassword, hash);
```

### 6.2 注入防护

- Prisma 自动防护 SQL 注入
- 验证所有用户输入
- 使用参数化查询

### 6.3 敏感数据

```typescript
// 不要在响应中返回敏感字段
const safeUser = {
  id: user.id,
  email: user.email,
  // 不要返回 password
};
```

### 6.4 Rate Limiting

```typescript
// API 限流
app.use('/api', apiLimiter);

// 登录限流
app.post('/login', loginLimiter, handler);
```

## 七、测试规范

### 7.1 测试命名

```typescript
describe('UserService', () => {
  describe('register', () => {
    it('should create a new user', async () => { });
    it('should reject duplicate email', async () => { });
  });
});
```

### 7.2 测试原则

- 一个测试一个断言
- Arrange-Act-Assert 模式
- 使用 describe 组织测试
- 合理的 mock

## 八、日志规范

### 8.1 日志级别

```typescript
console.error('💥 Error:', error);   // 错误
console.warn('⚠️ Warning:', info);   // 警告
console.log('ℹ️ Info:', info);       // 信息
console.debug('🔍 Debug:', info);   // 调试
```

### 8.2 日志内容

```typescript
// 包含上下文信息
console.log({
  userId: req.user?.id,
  action: 'user.login',
  ip: req.ip,
  timestamp: new Date().toISOString(),
});
```

## 九、环境变量

### 9.1 敏感信息

- 不提交 `.env` 文件
- 使用 `.env.example` 作为模板
- 生产环境使用环境变量或密钥管理服务

### 9.2 类型验证

```typescript
// 使用 Zod 验证
const envSchema = z.object({
  DATABASE_URL: z.string().url(),
  JWT_SECRET: z.string().min(32),
});

const result = envSchema.safeParse(process.env);
```

## 十、Git 工作流

### 10.1 分支命名

```
feature/user-auth
feature/order-system
bugfix/login-error
hotfix/critical-fix
release/v1.0.0
```

### 10.2 Commit Message

遵循 Conventional Commits 规范：

```
feat(auth): 添加 JWT 认证
fix(user): 修复用户查询返回空数组的问题
docs: 更新 API 文档
style: 格式化代码
refactor(user): 重构用户服务层
perf: 优化数据库查询
test: 添加用户注册测试
chore: 更新依赖
```

## 十一、代码审查清单

- [ ] 代码是否遵循命名规范
- [ ] 是否有适当的错误处理
- [ ] 是否添加了必要的注释
- [ ] 是否有性能问题
- [ ] 是否有安全风险
- [ ] 是否添加了测试
- [ ] API 是否遵循 RESTful 规范
- [ ] 提交信息是否规范
