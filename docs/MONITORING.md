# ===========================================
# API 监控与可观测性
# ===========================================

## 1. 请求追踪

### Request ID 追踪
每个请求都有一个唯一的 `X-Request-ID`:
```typescript
// 请求
GET /api/v1/users
X-Request-ID: abc-123-def

// 响应
X-Request-ID: abc-123-def
```

### 日志关联
所有日志包含 requestId:
```json
{
  "level": "info",
  "requestId": "abc-123-def",
  "msg": "User fetched",
  "userId": "user_456",
  "duration": 45
}
```

---

## 2. 性能指标

### 关键指标
| 指标 | 目标 | 告警阈值 |
|------|------|----------|
| P50 延迟 | < 50ms | > 200ms |
| P95 延迟 | < 200ms | > 500ms |
| P99 延迟 | < 500ms | > 1s |
| 错误率 | < 0.1% | > 1% |
| 可用性 | > 99.9% | < 99.5% |

### 获取性能数据
```bash
# 使用 Prometheus 格式
curl http://localhost:3000/metrics
```

---

## 3. 健康检查

### 端点
- `/ping` - 快速 ping
- `/health` - 基础健康
- `/health/detailed` - 详细状态
- `/ready` - K8s 就绪
- `/live` - K8s 存活

---

## 4. 日志级别

### 级别说明
| 级别 | 用途 | 生产环境 |
|------|------|----------|
| fatal | 系统不可用 | ✅ 记录 |
| error | 操作失败 | ✅ 记录 |
| warn | 潜在问题 | ✅ 记录 |
| info | 重要事件 | ✅ 记录 |
| debug | 调试信息 | ❌ 跳过 |
| trace | 详细追踪 | ❌ 跳过 |

### 生产日志配置
```env
LOG_LEVEL=warn
LOG_PRETTY=false
```

---

## 5. 告警规则

### Prometheus 告警规则 (prometheus.yml)
```yaml
groups:
  - name: express-api
    rules:
      # 高错误率
      - alert: HighErrorRate
        expr: rate(http_requests_total{status=~"5.."}[5m]) > 0.01
        for: 5m
        labels:
          severity: critical
        annotations:
          summary: "High error rate detected"
          
      # 高延迟
      - alert: HighLatency
        expr: histogram_quantile(0.95, http_request_duration_seconds) > 0.5
        for: 5m
        labels:
          severity: warning
```

---

## 6. Grafana Dashboard

### 推荐面板
1. **请求率** - requests/second 按端点分组
2. **延迟分布** - P50/P95/P99
3. **错误分布** - 4xx/5xx 按类型
4. **数据库连接** - 活跃/等待
5. **缓存命中率** - Redis/Memory
6. **内存使用** - 堆/常驻

---

## 7. 日志聚合

### 结构化日志字段
```typescript
{
  "timestamp": "2026-05-15T15:12:15.000Z",
  "level": "info",
  "requestId": "req-123",
  "userId": "user-456",
  "action": "user.fetch",
  "duration": 45,
  "status": 200,
  "method": "GET",
  "path": "/api/v1/users",
  "ip": "192.168.1.1",
  "userAgent": "Mozilla/5.0...",
  "error": null
}
```

### 日志存储建议
- **开发**: 控制台 (pino-pretty)
- **生产**: Loki/ELK/S3 + CloudWatch
- **长期**: S3 + Athena 查询
