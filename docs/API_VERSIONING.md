# API 版本控制
# 支持 API 演进和向后兼容

## 版本策略

### 当前版本: v1
- 基准版本，稳定优先
- 所有 Breaking Changes 必须发布新版本

### 版本路径
```
/api/v1/*  - 当前稳定版本
/api/v2/*  - 下一个主要版本
```

## 版本协商

### 方式一: URL 路径 (推荐)
```
GET /api/v1/users
GET /api/v2/users
```

### 方式二: Header (可选)
```
Accept: application/vnd.api.v1+json
Accept: application/vnd.api.v2+json
```

## 路由版本控制实现

### src/main/app.ts 增强
```typescript
// API 版本配置
const API_VERSIONS = {
  v1: {
    prefix: '/api/v1',
    status: 'stable',
    sunsetDate: null, // 计划废弃日期
  },
  v2: {
    prefix: '/api/v2',
    status: 'beta',
    sunsetDate: null,
  },
};

// 废弃警告 Header
app.use((req, res, next) => {
  const version = req.path.match(/^\/api\/v(\d+)/)?.[1];
  if (version && API_VERSIONS[`v${version}`]?.status === 'deprecated') {
    res.set('Deprecation', 'true');
    res.set('Sunset', API_VERSIONS[`v${version}`].sunsetDate);
    res.set('Warning', '299 - "API version is deprecated"');
  }
  next();
});
```

## 版本迁移指南

### v1 → v2 Breaking Changes
1. 字段重命名
2. 响应格式变更
3. 认证方式变更

### 迁移策略
- 并行运行 v1 和 v2
- 提供 6 个月过渡期
- 通过 Warning Header 提示客户端
