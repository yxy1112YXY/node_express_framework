import { createApp } from './app';
import { config } from '@/config/env';
import { disconnectDatabase, pingDatabase } from '@/database/prisma';

/**
 * 启动服务器
 */
async function bootstrap(): Promise<void> {
  try {
    // 创建应用
    const app = createApp();

    // 数据库连接检查
    const dbConnected = await pingDatabase();
    if (!dbConnected) {
      console.error('❌ Database connection failed');
      process.exit(1);
    }
    console.log('✅ Database connected');

    // 启动服务器
    const server = app.listen(config.port, () => {
      console.log(`
╔═══════════════════════════════════════════════════════════╗
║                                                           ║
║   🚀 Server is running on port ${config.port}                     ║
║                                                           ║
║   Environment: ${config.nodeEnv.padEnd(40)}║
║   API URL:     http://localhost:${config.port}${config.apiPrefix}         ║
║   Health:      http://localhost:${config.port}${config.apiPrefix}/health ║
║                                                           ║
╚═══════════════════════════════════════════════════════════╝
      `);
    });

    // ===========================================
    // 优雅关闭
    // ===========================================
    
    const gracefulShutdown = async (signal: string): Promise<void> => {
      console.log(`\n${signal} received, starting graceful shutdown...`);

      // 停止接受新连接
      server.close(async () => {
        console.log('HTTP server closed');

        try {
          // 关闭数据库连接
          await disconnectDatabase();
          console.log('Database connection closed');

          console.log('✅ Graceful shutdown completed');
          process.exit(0);
        } catch (error) {
          console.error('❌ Error during shutdown:', error);
          process.exit(1);
        }
      });

      // 超时强制退出
      setTimeout(() => {
        console.error('❌ Forced shutdown after timeout');
        process.exit(1);
      }, 10000);
    };

    process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
    process.on('SIGINT', () => gracefulShutdown('SIGINT'));

    // 未捕获异常处理
    process.on('uncaughtException', (error) => {
      console.error('❌ Uncaught Exception:', error);
      gracefulShutdown('uncaughtException');
    });

    // 未处理的 Promise 拒绝
    process.on('unhandledRejection', (reason, promise) => {
      console.error('❌ Unhandled Rejection at:', promise, 'reason:', reason);
    });

  } catch (error) {
    console.error('❌ Failed to start server:', error);
    process.exit(1);
  }
}

// 启动应用
bootstrap();
