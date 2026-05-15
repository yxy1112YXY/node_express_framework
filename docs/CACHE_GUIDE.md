# Redis 缓存使用指南

## 概述

框架内置了两层缓存策略：

1. **Redis 缓存** (生产环境推荐)
   - 支持分布式部署
   - 数据持久化
   - 可配置 TTL

2. **内存缓存** (开发/降级)
   - 单进程访问
   - 快速响应
   - 自动降级

## 环境配置

```env
# 启用 Redis
REDIS_ENABLED=true
REDIS_URL=redis://localhost:6379
```

## 快速使用

### 1. 基本缓存操作

```typescript
import { getCache, setCache, delCache } from '@/shared/core/cache/cache-client';

// 设置缓存
await setCache('user:123', userData, { ttl: 300, prefix: 'user' });

// 获取缓存
const user = await getCache<User>('user:123');

// 删除缓存
await delCache('user:123', 'user');
```

### 2. 带缓存的函数

```typescript
import { withCache } from '@/shared/core/cache/cache-client';

async function getUserWithCache(userId: string) {
  return withCache(
    `user:${userId}`,
    () => userService.findById(userId),
    { ttl: 300, prefix: 'user' }
  );
}
```

### 3. 缓存统计

```typescript
import { getCacheStats } from '@/shared/core/cache/cache-client';

const stats = getCacheStats();
// { hits: 100, misses: 20, hitRate: 83.33, keys: 50 }
```

## 缓存键命名规范

```
{prefix}:{entity}:{id}:{field?}
```

示例：
- `user:123` - 用户基础信息
- `user:123:profile` - 用户资料
- `post:456:comments` - 文章评论列表
- `config:site_settings` - 站点配置

## TTL 建议

| 数据类型 | TTL | 说明 |
|----------|-----|------|
| 用户会话 | 15分钟 | 频繁变化 |
| 用户资料 | 5分钟 | 中等变化 |
| 配置信息 | 1小时 | 很少变化 |
| 列表数据 | 1分钟 | 频繁变化 |
| 热门数据 | 10分钟 | 中等变化 |

## 缓存失效策略

### 1. 主动失效 (推荐)
```typescript
// 更新用户时删除缓存
async function updateUser(id: string, data: UpdateUserDto) {
  const user = await userRepository.update(id, data);
  await delCache(`user:${id}`, 'user'); // 主动删除
  return user;
}
```

### 2. TTL 过期
```typescript
// 设置较短的 TTL 作为兜底
await setCache('user:123', user, { ttl: 300 }); // 5分钟后自动过期
```

### 3. 版本号控制
```typescript
// 缓存键包含版本号
const version = await getConfigVersion();
await setCache(`config:${version}`, data);
```

## 最佳实践

### ✅ 推荐
```typescript
// 使用 withCache 包装数据库查询
const users = await withCache(
  'users:list:page:1',
  () => userRepository.findAll({ page: 1 }),
  { ttl: 60 }
);
```

### ❌ 避免
```typescript
// 不要缓存过大的数据
await setCache('all:users', hugeArray); // 不好

// 不要设置过长的 TTL
await setCache('user:123', data, { ttl: 86400 }); // 24小时太长
```

## 监控

访问 `/api/v1/debug/cache/stats` 获取缓存统计：
```json
{
  "success": true,
  "data": {
    "hits": 150,
    "misses": 30,
    "hitRate": 83.33,
    "keys": 75
  }
}
```
