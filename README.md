# Express Enterprise Framework

> 企业级 Node.js 后端框架 | Express 5 + TypeScript 5 + Clean Architecture + Prisma

[![Node.js Version](https://img.shields.io/badge/node-%3E%3D20.0.0-brightgreen)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/typescript-5.x-blue)](https://www.typescriptlang.org/)
[![Express](https://img.shields.io/badge/express-5.x-orange)](https://expressjs.com/)
[![Prisma](https://img.shields.io/badge/prisma-6.x-violet)](https://www.prisma.io/)
[![License](https://img.shields.io/badge/license-MIT-yellow)](LICENSE)

## ✨ 特性

### 🏛️ Clean Architecture
基于六边形/洋葱架构，严格的依赖规则，清晰的职责划分。

### ⚡ 现代技术栈
- **Express 5** - 原生 async/await 支持
- **TypeScript 5** - 完整类型安全
- **Prisma 6** - 类型安全的 ORM
- **Redis** - 多级缓存 + 分布式锁

### 🛡️ 企业级特性
- **JWT 认证** - Access + Refresh Token
- **RBAC 授权** - 基于角色的访问控制
- **API 版本控制** - 多版本共存
- **国际化** - 8 种语言支持

### 🔄 韧性设计 (v2.0 新增)
- **断路器模式** - 服务熔断 + 慢调用检测 + 自适应阈值
- **智能重试** - 指数退避 + 抖动 + 重试预算
- **事务管理** - 乐观锁 + 嵌套事务
- **优雅关机** - 平滑关闭零丢失
- **背压处理** - 请求队列 + 并发限制 + 优雅降级
- **服务预热** - 数据库/缓存预热 + JIT 优化

### 🔒 安全增强 (v3.0 新增)
- **审计日志** - 认证事件 + 敏感操作 + IP 黑名单
- **API 签名** - HMAC 签名验证 + 防重放攻击
- **API Key 管理** - 密钥轮换 + 权限控制
- **分布式限流** - Redis 滑动窗口算法

### 📊 监控运维 (v3.0 增强)
- **Prometheus 指标** - 请求/数据库/缓存/业务指标
- **健康检查** - K8s 探针 + 健康评分 + 依赖检查
- **结构化日志** - ECS 格式 + 上下文传播 + 日志采样
- **分布式追踪** - OpenTelemetry 集成 + trace context 传播
- **性能监控** - TTFB/延迟监控 + 慢查询检测
- **Docker/K8s** - 容器化部署 + HPA + PDB

## 🚀 快速开始

### 环境要求
- Node.js ≥ 20.0.0
- pnpm ≥ 8.0.0
- PostgreSQL 16 (可选，使用 Docker)
- Redis 7 (可选，使用 Docker)

### 安装

```bash
# 克隆项目
git clone <repository-url>
cd express_promise_frawork

# 安装依赖
pnpm install

# 复制环境变量
cp .env.example .env

# 启动数据库 (Docker)
docker-compose up -d postgres redis

# 生成 Prisma 客户端
pnpm db:generate

# 运行迁移
pnpm db:migrate

# 启动开发服务器
pnpm dev
```

### 访问

| 服务 | 地址 |
|------|------|
| API | http://localhost:3000/api/v1 |
| 健康检查 | http://localhost:3000/health |
| 详细健康 | http://localhost:3000/health/detailed |
| Prometheus | http://localhost:3000/metrics |
| 业务指标 | http://localhost:3000/metrics/business |
| OpenAPI 文档 | http://localhost:3000/api/docs |
| Swagger UI | http://localhost:3000/api/docs (开发环境) |

## 📁 项目结构

```
src/
├── main/                     # 应用入口
├── domain/                   # 领域层 (业务规则)
│   ├── entities/
│   ├── repositories/        # 仓储接口
│   └── services/            # 领域服务
├── application/              # 应用层 (用例)
│   ├── use-cases/
│   ├── ports/              # 端口接口
│   └── dto/                # 数据传输对象
├── infrastructure/           # 基础设施层
│   ├── persistence/        # 持久化实现
│   └── cache/             # 缓存实现
├── interfaces/               # 接口适配器层
│   └── http/              # HTTP 控制器
└── shared/                   # 共享模块
    └── core/               # 核心功能
```

## 🎯 核心模块

### 依赖注入
```typescript
import { container, inject } from './shared/core/di/container.js';

container.registerSingleton(UserRepository, () => new PrismaUserRepository());

class UserService {
  constructor(@inject(UserRepository) private userRepo: IUserRepository) {}
}
```

### 断路器
```typescript
import { getCircuitBreaker } from './shared/core/resilience/circuit-breaker.js';

const breaker = getCircuitBreaker('external-api', {
  failureThreshold: 5,
  timeout: 60000,
});

const result = await breaker.execute(() => externalService.call());
```

### 智能重试
```typescript
import { retry, RetryStrategies } from './shared/core/resilience/retry.js';

await retry(() => apiCall(), RetryStrategies.standard);
```

### 优雅关机
```typescript
import { setupGracefulShutdown } from './shared/core/graceful-shutdown/shutdown.js';

setupGracefulShutdown({
  server,
  timeout: 30000,
  onShutdown: async () => { /* 清理资源 */ },
});
```

## 📚 文档

完整开发文档: [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)

## 🧪 测试

```bash
# 运行所有测试
pnpm test

# 监听模式
pnpm test:watch

# 覆盖率
pnpm test:coverage

# E2E 测试
pnpm test:e2e
```

## 🐳 Docker 部署

```bash
# 开发环境
docker-compose up -d api-dev postgres redis

# 生产环境
docker-compose -f docker-compose.prod.yml up -d

# 查看日志
docker-compose logs -f api
```

## ☸️ Kubernetes

```bash
# 部署
kubectl apply -f kubernetes/deployment.yaml

# 扩缩容
kubectl scale deployment express-api --replicas=5

# 查看日志
kubectl logs -l app=express-api -f
```

## 📦 NPM 脚本

| 脚本 | 说明 |
|------|------|
| `pnpm dev` | 开发服务器 |
| `pnpm build` | 构建生产版本 |
| `pnpm start` | 启动生产服务器 |
| `pnpm lint` | ESLint 检查 |
| `pnpm check` | TypeScript 检查 |
| `pnpm test` | 运行测试 |
| `pnpm db:generate` | 生成 Prisma 客户端 |
| `pnpm db:migrate` | 运行迁移 |
| `pnpm db:studio` | Prisma Studio |

## 🤝 贡献

1. Fork 本仓库
2. 创建特性分支 (`git checkout -b feature/amazing-feature`)
3. 提交更改 (`git commit -m 'feat: add amazing feature'`)
4. 推送到分支 (`git push origin feature/amazing-feature`)
5. 创建 Pull Request

## 📄 许可证

本项目基于 MIT 许可证 - 详见 [LICENSE](LICENSE) 文件

## 🙏 致谢

基于以下最佳实践构建:

- [Node.js Clean Architecture 2026](https://www.hirenodejs.com/blog/nodejs-clean-architecture-2026)
- [Express Best Practices 2025](https://centizen.substack.com/p/28-essential-nodejs-and-express-best)
- [API Design Best Practices](https://voostack.com/blogs/api-design-best-practices-2025)
- [Circuit Breaker Pattern](https://dev.to/axiom_agent/nodejs-circuit-breaker-pattern-in-production)
