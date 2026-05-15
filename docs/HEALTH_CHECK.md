# Health Check API 文档

## 端点列表

### 1. 简单 Ping
```
GET /ping
```
快速响应，用于负载均衡器检测。

**响应:**
```
pong
```

---

### 2. 基础健康检查
```
GET /health
```

**响应:**
```json
{
  "success": true,
  "data": {
    "status": "healthy",
    "timestamp": "2026-05-15T15:12:15.000Z",
    "uptime": 3600.5
  }
}
```

---

### 3. 详细健康检查
```
GET /health/detailed
```

**响应:**
```json
{
  "success": true,
  "data": {
    "health": {
      "status": "healthy",
      "timestamp": "2026-05-15T15:12:15.000Z",
      "uptime": 3600.5,
      "version": "1.0.0",
      "environment": "production"
    },
    "components": [
      {
        "name": "database",
        "status": "up",
        "latency": 5,
        "message": "MySQL connected"
      },
      {
        "name": "redis",
        "status": "up",
        "latency": 2,
        "message": "Redis connected"
      },
      {
        "name": "memory",
        "status": "up",
        "message": "Heap: 120MB / 256MB (46.8%)"
      },
      {
        "name": "event_loop",
        "status": "up",
        "message": "Lag: 2ms"
      }
    ],
    "checks": {
      "database": true,
      "redis": true
    }
  }
}
```

**健康状态值:**
- `healthy`: 所有组件正常
- `degraded`: 部分组件降级但可服务
- `unhealthy`: 关键组件不可用

---

### 4. 就绪探针 (K8s)
```
GET /ready
```
用于 Kubernetes readiness 检查。

**响应:**
```json
{
  "ready": true,
  "timestamp": "2026-05-15T15:12:15.000Z"
}
```

---

### 5. 存活探针 (K8s)
```
GET /live
```
用于 Kubernetes liveness 检查。

**响应:**
```json
{
  "alive": true,
  "timestamp": "2026-05-15T15:12:15.000Z",
  "uptime": 3600.5
}
```

---

## 组件状态说明

| 组件 | 说明 | 降级影响 |
|------|------|----------|
| database | MySQL/PostgreSQL 连接 | 服务不可用 |
| redis | Redis 缓存连接 | 降级运行，无缓存 |
| memory | 堆内存使用率 | >80% 降级，>90% 不可用 |
| event_loop | 事件循环延迟 | >100ms 降级，>500ms 不可用 |
