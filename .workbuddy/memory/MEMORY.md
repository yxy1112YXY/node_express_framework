# 长期记忆 - Express Enterprise Framework

## 项目概述

为团队创建了一套**企业级 Express 5 + Prisma + TypeScript 后端框架**，基于 Clean Architecture + DDD 模式设计。

## 核心技术栈

- **Express 5** - Web 框架
- **Prisma 6** - ORM (支持 MySQL/PostgreSQL/MongoDB)
- **TypeScript 5** - 类型系统
- **Vitest** - 测试框架
- **Pino** - 高性能日志
- **Zod** - 数据验证
- **JWT** - 认证
- **Helmet** - 安全头

## 架构特点

### 1. Clean Architecture 分层
```
shared/     → 核心层 (无外部依赖)
modules/    → 功能层 (依赖核心层)
main/       → 入口层 (组合所有)
```

### 2. 统一错误处理体系
- 完整的错误码枚举 (1000-6999)
- AppError 类层次结构
- 全局错误中间件

### 3. 统一响应格式
- ApiResult 类
- Express Response 扩展

### 4. 安全特性
- JWT + Refresh Token
- Rate Limiting
- Helmet 安全头
- 输入验证 (Zod)

## 关键文件

| 文件 | 说明 |
|------|------|
| `src/shared/core/errors/` | 错误处理系统 |
| `src/shared/core/middleware/` | 中间件集合 |
| `src/shared/core/response/` | 响应格式化 |
| `src/shared/config/env.ts` | 配置管理 |
| `src/shared/database/prisma.ts` | Prisma 客户端 |
| `src/modules/users/` | 完整用户模块示例 |

## 学习资源

- `docs/ARCHITECTURE.md` - 详细架构文档
- `docs/CODING_STANDARDS.md` - 开发规范
- `README.md` - 项目说明

## 启动命令

```bash
pnpm install
pnpm db:generate
pnpm db:migrate
pnpm dev
```
