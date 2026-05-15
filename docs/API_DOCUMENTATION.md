# API 文档

## 认证

### 注册用户

```
POST /api/v1/users/register
```

**请求体：**

```json
{
  "email": "user@example.com",
  "username": "username",
  "password": "Password123",
  "name": "张三",
  "phone": "13800138000"
}
```

**响应 (201 Created)：**

```json
{
  "success": true,
  "data": {
    "user": {
      "id": "clx1234567890",
      "email": "user@example.com",
      "username": "username",
      "name": "张三",
      "avatar": null,
      "phone": "13800138000",
      "status": "ACTIVE",
      "role": "USER",
      "emailVerified": false,
      "createdAt": "2024-01-01T00:00:00.000Z",
      "updatedAt": "2024-01-01T00:00:00.000Z"
    },
    "accessToken": "eyJhbGciOiJIUzI1NiIs...",
    "refreshToken": "eyJhbGciOiJIUzI1NiIs...",
    "expiresIn": "7d"
  },
  "message": "注册成功"
}
```

### 用户登录

```
POST /api/v1/users/login
```

**请求体：**

```json
{
  "email": "user@example.com",
  "password": "Password123"
}
```

**响应 (200 OK)：**

```json
{
  "success": true,
  "data": {
    "user": { ... },
    "accessToken": "eyJhbGciOiJIUzI1NiIs...",
    "refreshToken": "eyJhbGciOiJIUzI1NiIs...",
    "expiresIn": "7d"
  },
  "message": "登录成功"
}
```

### 刷新 Token

```
POST /api/v1/users/refresh
```

**请求体：**

```json
{
  "refreshToken": "eyJhbGciOiJIUzI1NiIs..."
}
```

**响应 (200 OK)：**

```json
{
  "success": true,
  "data": {
    "user": { ... },
    "accessToken": "eyJhbGciOiJIUzI1NiIs...",
    "refreshToken": "eyJhbGciOiJIUzI1NiIs...",
    "expiresIn": "7d"
  },
  "message": "刷新成功"
}
```

## 用户管理

### 获取当前用户

```
GET /api/v1/users/me
Authorization: Bearer <accessToken>
```

**响应 (200 OK)：**

```json
{
  "success": true,
  "data": {
    "id": "clx1234567890",
    "email": "user@example.com",
    "username": "username",
    "name": "张三",
    "avatar": null,
    "phone": "13800138000",
    "status": "ACTIVE",
    "role": "USER",
    "emailVerified": false,
    "createdAt": "2024-01-01T00:00:00.000Z",
    "updatedAt": "2024-01-01T00:00:00.000Z"
  }
}
```

### 更新当前用户

```
PATCH /api/v1/users/me
Authorization: Bearer <accessToken>
```

**请求体：**

```json
{
  "name": "李四",
  "phone": "13900139000",
  "avatar": "https://example.com/avatar.jpg"
}
```

### 获取用户列表 (需管理员权限)

```
GET /api/v1/users?page=1&pageSize=20&sortBy=createdAt&sortOrder=desc
Authorization: Bearer <accessToken>
```

**响应 (200 OK)：**

```json
{
  "success": true,
  "data": [
    { "id": "clx1", "email": "user1@example.com", ... },
    { "id": "clx2", "email": "user2@example.com", ... }
  ],
  "meta": {
    "page": 1,
    "pageSize": 20,
    "total": 100,
    "totalPages": 5,
    "hasNext": true,
    "hasPrev": false
  }
}
```

### 删除用户 (需超级管理员)

```
DELETE /api/v1/users/:id
Authorization: Bearer <accessToken>
```

**响应 (204 No Content)**

## 健康检查

### 健康状态

```
GET /api/v1/health
```

**响应 (200 OK)：**

```json
{
  "success": true,
  "data": {
    "status": "healthy",
    "timestamp": "2024-01-01T00:00:00.000Z",
    "uptime": 3600.5
  }
}
```

## 错误码

| 错误码 | HTTP 状态 | 说明 |
|--------|-----------|------|
| BAD_REQUEST | 400 | 请求参数错误 |
| UNAUTHORIZED | 401 | 未认证 |
| FORBIDDEN | 403 | 无权限访问 |
| NOT_FOUND | 404 | 资源不存在 |
| CONFLICT | 409 | 资源冲突 |
| VALIDATION_ERROR | 422 | 验证错误 |
| RATE_LIMIT_EXCEEDED | 429 | 请求过于频繁 |
| INTERNAL_ERROR | 500 | 服务器内部错误 |

**错误响应示例：**

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "请求参数验证失败",
    "details": {
      "email": "请输入有效的邮箱地址",
      "password": "密码长度不能少于8个字符"
    }
  }
}
```
