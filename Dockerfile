# ===========================================
# Dockerfile - 多阶段构建 (企业级优化)
# ===========================================

# 阶段 1: 构建
FROM node:20-alpine AS builder

# 设置时区
RUN apk add --no-cache tzdata

WORKDIR /app

# 复制 package 文件
COPY package*.json ./

# 安装依赖
RUN npm ci --only=production=false

# 复制源代码
COPY tsconfig*.json ./
COPY prisma ./prisma/
COPY src ./src/

# 生成 Prisma 客户端
RUN npx prisma generate

# 构建 TypeScript
RUN npm run build

# ===========================================
# 阶段 2: 生产镜像 (优化)
# ===========================================

FROM node:20-alpine AS production

# 安装时区和必要工具
RUN apk add --no-cache \
    dumb-init \
    tzdata \
    curl \
    && rm -rf /var/cache/apk/*

WORKDIR /app

# 创建非 root 用户和组
RUN addgroup -g 1001 -S nodejs && \
    adduser -S nodejs -u 1001 -G nodejs

# 复制 package 文件
COPY package*.json ./

# 安装生产依赖
RUN npm ci --only=production && \
    npm cache clean --force

# 从构建阶段复制
COPY --from=builder --chown=nodejs:nodejs /app/dist ./dist
COPY --from=builder --chown=nodejs:nodejs /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder --chown=nodejs:nodejs /app/prisma ./prisma

# 设置环境变量
ENV NODE_ENV=production
ENV PORT=3000
ENV npm_config_cache=/app/.npm

# 暴露端口
EXPOSE 3000

# 健康检查 (增强)
HEALTHCHECK --interval=30s --timeout=10s --start-period=15s --retries=3 --start-interval=10s \
    CMD node -e "
        const http = require('http');
        http.get('http://localhost:3000/ping', (res) => {
            if (res.statusCode === 200) process.exit(0);
            else process.exit(1);
        }).on('error', () => process.exit(1));
    "

# 使用 dumb-init 管理进程
USER nodejs

# 设置信号处理
STOPSIGNAL SIGTERM

# 启动命令
CMD ["dumb-init", "node", "dist/main/server.js"]
