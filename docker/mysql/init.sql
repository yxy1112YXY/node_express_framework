-- ===========================================
-- MySQL 初始化脚本
-- ===========================================

-- 创建数据库 (如果不存在)
CREATE DATABASE IF NOT EXISTS express_db
    CHARACTER SET utf8mb4
    COLLATE utf8mb4_unicode_ci;

-- 使用数据库
USE express_db;

-- 创建用户 (可选)
-- CREATE USER IF NOT EXISTS 'express_user'@'%' IDENTIFIED BY 'express_password';
-- GRANT ALL PRIVILEGES ON express_db.* TO 'express_user'@'%';
-- FLUSH PRIVILEGES;

-- 设置时区
SET GLOBAL time_zone = '+08:00';
SET time_zone = '+08:00';

-- 完成
SELECT 'Database initialization completed' AS status;
