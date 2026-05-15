import { Router } from 'express';
import userRoutes from '@/modules/user/user.routes';

const router = Router();

/**
 * API 路由配置
 */

// 用户模块
router.use('/users', userRoutes);

/**
 * 健康检查端点
 */
router.get('/health', (_req, res) => {
  res.json({
    success: true,
    data: {
      status: 'healthy',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
    },
  });
});

export default router;
