/**
 * 常见问题与解决方案
 */

import { AppError } from '../../shared/core/errors/app-error.js';
import { config } from '../../shared/config/env.js';
import { logger } from '../../shared/core/utils/logger.js';

// ===========================================
// FAQ 类型定义
// ===========================================

export interface FAQItem {
  question: string;
  answer: string;
  tags?: string[];
}

// ===========================================
// 常见问题列表
// ===========================================

export const faqList: FAQItem[] = [
  {
    question: '如何配置数据库连接？',
    answer: `
在 .env 文件中设置 DATABASE_URL:

\`\`\`env
# MySQL
DATABASE_URL=mysql://user:password@localhost:3306/database

# PostgreSQL
DATABASE_URL=postgresql://user:password@localhost:5432/database

# MongoDB
DATABASE_URL=mongodb://user:password@localhost:27017/database
\`\`\`
    `,
    tags: ['database', 'configuration'],
  },
  {
    question: '如何启用 Redis 缓存？',
    answer: `
1. 确保 Redis 已安装并运行
2. 在 .env 中设置:
\`\`\`env
REDIS_ENABLED=true
REDIS_URL=redis://localhost:6379
\`\`\`
    `,
    tags: ['redis', 'cache'],
  },
  {
    question: '如何创建管理员账号？',
    answer: `
1. 注册普通用户
2. 在数据库中手动更新角色:
\`\`\`sql
UPDATE users SET role = 'ADMIN' WHERE email = 'your-email@example.com';
\`\`\`
    `,
    tags: ['auth', 'admin'],
  },
  {
    question: 'API 限流如何配置？',
    answer: `
在 .env 中调整限流参数:
\`\`\`env
RATE_LIMIT_WINDOW_MS=60000    # 时间窗口 (毫秒)
RATE_LIMIT_MAX_REQUESTS=100  # 最大请求数
\`\`\`
    `,
    tags: ['rate-limit', 'security'],
  },
  {
    question: '如何部署到生产环境？',
    answer: `
1. 构建 Docker 镜像
2. 配置环境变量
3. 使用 docker-compose 启动
4. 运行数据库迁移

详细步骤请参考 DEPLOYMENT.md
    `,
    tags: ['deployment', 'production'],
  },
  {
    question: '如何添加新的业务模块？',
    answer: `
参考 src/modules/users 模块的结构:

\`\`\`
src/modules/{module}/
├── dto/           # 数据传输对象
├── repository.ts  # 数据访问层
├── service.ts    # 业务逻辑
├── controller.ts  # HTTP 处理
└── router.ts     # 路由定义
\`\`\`
    `,
    tags: ['development', 'architecture'],
  },
  {
    question: 'JWT Token 过期了怎么办？',
    answer: `
使用 Refresh Token 刷新 Access Token:

\`\`\`
POST /api/v1/auth/refresh
{
  "refreshToken": "your-refresh-token"
}
\`\`\`
    `,
    tags: ['auth', 'jwt'],
  },
  {
    question: '如何查看 API 文档？',
    answer: `
开发环境下访问: http://localhost:3000/api/docs

需要先设置 NODE_ENV=development
    `,
    tags: ['documentation', 'api'],
  },
];

// ===========================================
// 错误码速查表
// ===========================================

export const errorCodeReference = {
  // 1xxx - 通用错误
  '1000': '系统错误',
  '1001': '系统繁忙',
  '1002': '服务维护中',
  
  // 2xxx - 验证错误
  '2000': '验证错误',
  '2001': '参数错误',
  '2002': '参数缺失',
  '2003': '格式错误',
  
  // 3xxx - 认证错误
  '3000': '认证错误',
  '3001': '未登录',
  '3002': 'Token 无效',
  '3003': 'Token 过期',
  '3004': '权限不足',
  '3005': '账户已锁定',
  
  // 4xxx - 资源错误
  '4000': '资源错误',
  '4001': '资源不存在',
  '4002': '资源已存在',
  '4003': '资源已删除',
  
  // 5xxx - 业务错误
  '5000': '业务错误',
  '5001': '余额不足',
  '5002': '库存不足',
  '5003': '订单状态错误',
  
  // 6xxx - 第三方错误
  '6000': '第三方服务错误',
  '6001': '支付失败',
  '6002': '短信发送失败',
  '6003': '邮件发送失败',
};

// ===========================================
// 健康状态说明
// ===========================================

export const healthStatusGuide = {
  healthy: {
    status: 'healthy',
    statusCode: 200,
    message: '所有服务正常运行',
    actions: [],
  },
  degraded: {
    status: 'degraded',
    statusCode: 200,
    message: '部分服务降级，但不影响主要功能',
    actions: [
      '检查日志中的警告信息',
      '监控 Redis 连接状态',
      '检查内存使用情况',
    ],
  },
  unhealthy: {
    status: 'unhealthy',
    statusCode: 503,
    message: '关键服务不可用',
    actions: [
      '检查数据库连接',
      '查看错误日志',
      '考虑重启服务',
    ],
  },
};

// ===========================================
// 性能优化建议
// ===========================================

export const performanceTips = [
  {
    title: '启用 Redis 缓存',
    description: '减少数据库查询，提升响应速度',
    impact: '响应时间 -50%',
  },
  {
    title: '添加数据库索引',
    description: '优化查询性能',
    impact: '查询速度 +10x',
  },
  {
    title: '使用连接池',
    description: '复用数据库连接',
    impact: '并发处理 +5x',
  },
  {
    title: '启用 Gzip 压缩',
    description: '减少网络传输',
    impact: '传输大小 -70%',
  },
  {
    title: '使用 CDN',
    description: '静态资源缓存',
    impact: '加载时间 -60%',
  },
];

// ===========================================
// 安全检查清单
// ===========================================

export const securityChecklist = [
  '✅ 修改默认的 JWT Secret',
  '✅ 启用 HTTPS',
  '✅ 配置正确的 CORS',
  '✅ 限制数据库权限',
  '✅ 启用 Rate Limiting',
  '✅ 隐藏错误详情',
  '✅ 定期更新依赖',
  '✅ 使用环境变量存储密钥',
  '✅ 启用安全响应头',
  '✅ 配置日志审计',
];

/**
 * 获取 FAQ 列表
 */
export function getFAQList(tags?: string[]): FAQItem[] {
  if (!tags || tags.length === 0) {
    return faqList;
  }
  
  return faqList.filter((faq) => 
    faq.tags?.some((tag) => tags.includes(tag))
  );
}

/**
 * 搜索 FAQ
 */
export function searchFAQ(query: string): FAQItem[] {
  const lowerQuery = query.toLowerCase();
  
  return faqList.filter((faq) => 
    faq.question.toLowerCase().includes(lowerQuery) ||
    faq.answer.toLowerCase().includes(lowerQuery)
  );
}

/**
 * 获取错误码说明
 */
export function getErrorCodeDescription(code: string | number): string {
  return errorCodeReference[code as keyof typeof errorCodeReference] || '未知错误';
}

/**
 * 获取健康状态建议
 */
export function getHealthAdvice(status: 'healthy' | 'degraded' | 'unhealthy') {
  return healthStatusGuide[status];
}
