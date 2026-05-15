# Git Commit Message Convention

## 格式

```
<type>(<scope>): <subject>

<body>

<footer>
```

## Type 类型

| Type | 说明 |
|------|------|
| feat | 新功能 |
| fix | 修复 bug |
| docs | 文档更新 |
| style | 代码格式（不影响功能） |
| refactor | 重构（不是修复 bug 或添加功能） |
| perf | 性能优化 |
| test | 测试相关 |
| build | 构建或依赖相关 |
| ci | CI/CD 配置 |
| chore | 其他更改 |

## Scope 范围

表示 commit 影响的范围，如：
- `user` - 用户模块
- `auth` - 认证模块
- `api` - API 相关
- `db` - 数据库相关
- `config` - 配置相关
- `*` - 多个模块

## Subject 主题

简短描述，不超过 50 个字符

**规则：**
- 使用中文或现在时态
- 不使用句号结尾
- 首字母小写
- 避免 "updated/added/changed"

## Body 正文

详细说明本次 commit 的动机以及与之前行为的对比。

## Footer 脚注

- 关联 Issue：`Closes #123`
- Breaking Change：`BREAKING CHANGE: ...`

## 示例

```
feat(user): 添加用户注册功能

- 支持邮箱注册
- 添加密码强度验证
- 实现 JWT 认证

Closes #123
```

```
fix(auth): 修复 Token 刷新失败的问题

当 refreshToken 为空时会导致 500 错误

Closes #456
```

```
refactor(db): 重构用户仓储层

- 分离查询逻辑和业务逻辑
- 添加事务支持
- 优化数据库查询性能

BREAKING CHANGE: UserRepository 接口变更
```

## 工具

使用 commitlint 验证提交信息格式：

```bash
# 安装 Husky (自动格式化)
npx husky install

# 手动验证
npx commitlint --edit $1
```
