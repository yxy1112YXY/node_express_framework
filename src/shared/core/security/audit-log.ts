/**
 * 安全审计日志模块
 * 记录所有安全相关事件，支持文件/数据库/Elasticsearch 输出
 */

import { Request } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { logger } from '../utils/logger.js';

// ===========================================
// 类型定义
// ===========================================

export enum AuditEventType {
  // 认证事件
  LOGIN_SUCCESS = 'auth.login.success',
  LOGIN_FAILED = 'auth.login.failed',
  LOGOUT = 'auth.logout',
  TOKEN_REFRESH = 'auth.token_refresh',
  TOKEN_REVOKED = 'auth.token_revoked',

  // 密码事件
  PASSWORD_CHANGE = 'auth.password_change',
  PASSWORD_RESET_REQUEST = 'auth.password_reset.request',
  PASSWORD_RESET_COMPLETE = 'auth.password_reset.complete',

  // 账户事件
  ACCOUNT_LOCKED = 'auth.account.locked',
  ACCOUNT_UNLOCKED = 'auth.account.unlocked',
  ACCOUNT_DISABLED = 'auth.account.disabled',
  ACCOUNT_ENABLED = 'auth.account.enabled',

  // 权限事件
  PERMISSION_GRANTED = 'permission.granted',
  PERMISSION_REVOKED = 'permission.revoked',
  ROLE_ASSIGNED = 'role.assigned',
  ROLE_REMOVED = 'role.removed',

  // API 访问事件
  API_ACCESS = 'api.access',
  API_RATE_LIMITED = 'api.rate_limited',
  API_BLOCKED = 'api.blocked',

  // 安全威胁
  SUSPICIOUS_ACTIVITY = 'security.suspicious',
  INTRUSION_ATTEMPT = 'security.intrusion',
  CSRF_ATTACK = 'security.csrf',
  XSS_ATTACK = 'security.xss',
  SQL_INJECTION_ATTEMPT = 'security.sql_injection',

  // 数据访问
  DATA_EXPORT = 'data.export',
  DATA_DELETE = 'data.delete',
  DATA_MODIFY = 'data.modify',

  // 配置变更
  CONFIG_CHANGE = 'config.change',
  SETTINGS_UPDATE = 'settings.update',
}

export interface AuditLogEntry {
  id: string;
  timestamp: number;
  eventType: AuditEventType;
  severity: AuditSeverity;
  userId?: string;
  username?: string;
  ip: string;
  userAgent?: string;
  requestId: string;
  resource?: string;
  action: string;
  result: AuditResult;
  metadata?: Record<string, unknown>;
  error?: string;
}

export enum AuditSeverity {
  DEBUG = 'debug',
  INFO = 'info',
  WARNING = 'warning',
  ERROR = 'error',
  CRITICAL = 'critical',
}

export enum AuditResult {
  SUCCESS = 'success',
  FAILURE = 'failure',
  BLOCKED = 'blocked',
  PARTIAL = 'partial',
}

export interface AuditLogFilter {
  startDate?: Date;
  endDate?: Date;
  userId?: string;
  eventTypes?: AuditEventType[];
  severity?: AuditSeverity;
  ip?: string;
  limit?: number;
  offset?: number;
}

// ===========================================
// IP 黑名单/白名单
// ===========================================

export interface IpRule {
  ip: string;
  type: 'whitelist' | 'blacklist';
  reason?: string;
  expiresAt?: number;
  createdAt: number;
}

class IpAccessControl {
  private whitelist = new Map<string, IpRule>();
  private blacklist = new Map<string, IpRule>();

  constructor() {
    this.loadRules();
  }

  /**
   * 添加 IP 规则
   */
  addRule(ip: string, type: 'whitelist' | 'blacklist', reason?: string, expiresAt?: number): void {
    const rule: IpRule = {
      ip,
      type,
      reason,
      expiresAt,
      createdAt: Date.now(),
    };

    if (type === 'whitelist') {
      this.whitelist.set(ip, rule);
    } else {
      this.blacklist.set(ip, rule);
    }

    this.saveRules();
    logger.info({ ip, type, reason }, 'IP rule added');
  }

  /**
   * 移除 IP 规则
   */
  removeRule(ip: string): boolean {
    let removed = this.whitelist.delete(ip);
    removed = this.blacklist.delete(ip) || removed;
    if (removed) {
      this.saveRules();
      logger.info({ ip }, 'IP rule removed');
    }
    return removed;
  }

  /**
   * 检查 IP 是否允许访问
   */
  isAllowed(ip: string): { allowed: boolean; reason?: string } {
    // 检查是否过期
    this.cleanExpiredRules();

    // 白名单优先
    const whitelistRule = this.whitelist.get(ip);
    if (whitelistRule) {
      return { allowed: true };
    }

    // 检查黑名单
    const blacklistRule = this.blacklist.get(ip);
    if (blacklistRule) {
      return { allowed: false, reason: blacklistRule.reason || 'IP is blocked' };
    }

    return { allowed: true };
  }

  /**
   * 获取所有规则
   */
  getRules(): IpRule[] {
    return [
      ...Array.from(this.whitelist.values()),
      ...Array.from(this.blacklist.values()),
    ];
  }

  /**
   * 清理过期规则
   */
  private cleanExpiredRules(): void {
    const now = Date.now();

    for (const [ip, rule] of this.blacklist) {
      if (rule.expiresAt && rule.expiresAt < now) {
        this.blacklist.delete(ip);
      }
    }

    for (const [ip, rule] of this.whitelist) {
      if (rule.expiresAt && rule.expiresAt < now) {
        this.whitelist.delete(ip);
      }
    }
  }

  /**
   * 加载规则 (从文件)
   */
  private loadRules(): void {
    // 实际应用中从数据库或文件加载
    // 这里简化处理
  }

  /**
   * 保存规则
   */
  private saveRules(): void {
    // 实际应用中保存到数据库或文件
  }
}

// ===========================================
// 审计日志存储器
// ===========================================

interface AuditStorage {
  write(entry: AuditLogEntry): Promise<void>;
  query(filter: AuditLogFilter): Promise<AuditLogEntry[]>;
  count(filter: AuditLogFilter): Promise<number>;
}

class InMemoryAuditStorage implements AuditStorage {
  private logs: AuditLogEntry[] = [];
  private readonly maxSize = 10000;

  async write(entry: AuditLogEntry): Promise<void> {
    this.logs.push(entry);

    // 限制内存中存储的日志数量
    if (this.logs.length > this.maxSize) {
      this.logs = this.logs.slice(-this.maxSize);
    }
  }

  async query(filter: AuditLogFilter): Promise<AuditLogEntry[]> {
    let results = this.logs;

    if (filter.startDate) {
      results = results.filter((l) => l.timestamp >= filter.startDate!.getTime());
    }
    if (filter.endDate) {
      results = results.filter((l) => l.timestamp <= filter.endDate!.getTime());
    }
    if (filter.userId) {
      results = results.filter((l) => l.userId === filter.userId);
    }
    if (filter.eventTypes && filter.eventTypes.length > 0) {
      results = results.filter((l) => filter.eventTypes!.includes(l.eventType));
    }
    if (filter.severity) {
      results = results.filter((l) => l.severity === filter.severity);
    }
    if (filter.ip) {
      results = results.filter((l) => l.ip === filter.ip);
    }

    const offset = filter.offset || 0;
    const limit = filter.limit || 100;

    return results.slice(offset, offset + limit);
  }

  async count(filter: AuditLogFilter): Promise<number> {
    const results = await this.query({ ...filter, limit: undefined, offset: undefined });
    return results.length;
  }
}

// ===========================================
// 审计日志服务
// ===========================================

class AuditLogService {
  private storage: AuditStorage;
  private ipControl: IpAccessControl;
  private listeners = new Map<AuditEventType, Set<(entry: AuditLogEntry) => void>>();

  constructor() {
    this.storage = new InMemoryAuditStorage();
    this.ipControl = new IpAccessControl();
  }

  /**
   * 记录审计日志
   */
  async log(
    eventType: AuditEventType,
    options: {
      severity?: AuditSeverity;
      userId?: string;
      username?: string;
      req?: Request;
      requestId?: string;
      resource?: string;
      action: string;
      result: AuditResult;
      metadata?: Record<string, unknown>;
      error?: Error;
    }
  ): Promise<AuditLogEntry> {
    const entry: AuditLogEntry = {
      id: uuidv4(),
      timestamp: Date.now(),
      eventType,
      severity: options.severity || this.getDefaultSeverity(eventType),
      userId: options.userId,
      username: options.username,
      ip: options.req?.ip || options.req?.socket?.remoteAddress || 'unknown',
      userAgent: options.req?.get('user-agent'),
      requestId: options.requestId || options.req?.requestId || uuidv4(),
      resource: options.resource,
      action: options.action,
      result: options.result,
      metadata: options.metadata,
      error: options.error?.message,
    };

    // 写入存储
    await this.storage.write(entry);

    // 记录到主日志
    const logData = {
      auditId: entry.id,
      eventType: entry.eventType,
      severity: entry.severity,
      userId: entry.userId,
      ip: entry.ip,
      action: entry.action,
      result: entry.result,
    };

    switch (entry.severity) {
      case AuditSeverity.CRITICAL:
      case AuditSeverity.ERROR:
        logger.error(logData, `Audit: ${entry.action}`);
        break;
      case AuditSeverity.WARNING:
        logger.warn(logData, `Audit: ${entry.action}`);
        break;
      default:
        logger.info(logData, `Audit: ${entry.action}`);
    }

    // 触发监听器
    const listeners = this.listeners.get(eventType);
    if (listeners) {
      for (const listener of listeners) {
        try {
          listener(entry);
        } catch (err) {
          logger.error({ error: err, eventType }, 'Audit listener error');
        }
      }
    }

    return entry;
  }

  /**
   * 记录认证成功
   */
  async logLoginSuccess(
    req: Request,
    userId: string,
    username: string,
    metadata?: Record<string, unknown>
  ): Promise<AuditLogEntry> {
    return this.log(AuditEventType.LOGIN_SUCCESS, {
      severity: AuditSeverity.INFO,
      userId,
      username,
      req,
      action: `User ${username} logged in successfully`,
      result: AuditResult.SUCCESS,
      metadata,
    });
  }

  /**
   * 记录认证失败
   */
  async logLoginFailed(
    req: Request,
    username: string,
    reason: string,
    error?: Error
  ): Promise<AuditLogEntry> {
    return this.log(AuditEventType.LOGIN_FAILED, {
      severity: AuditSeverity.WARNING,
      req,
      action: `Login failed for ${username}: ${reason}`,
      result: AuditResult.FAILURE,
      error,
      metadata: { username, reason },
    });
  }

  /**
   * 记录密码变更
   */
  async logPasswordChange(
    req: Request,
    userId: string,
    username: string,
    metadata?: Record<string, unknown>
  ): Promise<AuditLogEntry> {
    return this.log(AuditEventType.PASSWORD_CHANGE, {
      severity: AuditSeverity.WARNING,
      userId,
      username,
      req,
      action: `Password changed for user ${username}`,
      result: AuditResult.SUCCESS,
      metadata,
    });
  }

  /**
   * 记录可疑活动
   */
  async logSuspiciousActivity(
    req: Request,
    description: string,
    metadata?: Record<string, unknown>
  ): Promise<AuditLogEntry> {
    return this.log(AuditEventType.SUSPICIOUS_ACTIVITY, {
      severity: AuditSeverity.WARNING,
      req,
      action: description,
      result: AuditResult.BLOCKED,
      metadata,
    });
  }

  /**
   * 记录安全攻击
   */
  async logSecurityThreat(
    req: Request,
    threatType: AuditEventType,
    description: string,
    metadata?: Record<string, unknown>
  ): Promise<AuditLogEntry> {
    return this.log(threatType, {
      severity: AuditSeverity.CRITICAL,
      req,
      action: description,
      result: AuditResult.BLOCKED,
      metadata: {
        ...metadata,
        path: req.path,
        method: req.method,
        query: req.query,
      },
    });
  }

  /**
   * 检查 IP 访问权限
   */
  checkIpAccess(ip: string): { allowed: boolean; reason?: string } {
    return this.ipControl.isAllowed(ip);
  }

  /**
   * 添加 IP 到黑名单
   */
  blockIp(ip: string, reason?: string, expiresIn?: number): void {
    const expiresAt = expiresIn ? Date.now() + expiresIn : undefined;
    this.ipControl.addRule(ip, 'blacklist', reason, expiresAt);
  }

  /**
   * 解除 IP 黑名单
   */
  unblockIp(ip: string): boolean {
    return this.ipControl.removeRule(ip);
  }

  /**
   * 查询审计日志
   */
  async query(filter: AuditLogFilter): Promise<AuditLogEntry[]> {
    return this.storage.query(filter);
  }

  /**
   * 统计审计日志
   */
  async count(filter: AuditLogFilter): Promise<number> {
    return this.storage.count(filter);
  }

  /**
   * 获取统计摘要
   */
  async getSummary(startDate: Date, endDate: Date): Promise<{
    totalEvents: number;
    eventsByType: Record<string, number>;
    eventsBySeverity: Record<string, number>;
    topBlockedIps: { ip: string; count: number }[];
    failedLogins: number;
  }> {
    const filter: AuditLogFilter = { startDate, endDate };
    const logs = await this.storage.query(filter);

    const eventsByType: Record<string, number> = {};
    const eventsBySeverity: Record<string, number> = {};
    const blockedByIp: Record<string, number> = {};
    let failedLogins = 0;

    for (const log of logs) {
      eventsByType[log.eventType] = (eventsByType[log.eventType] || 0) + 1;
      eventsBySeverity[log.severity] = (eventsBySeverity[log.severity] || 0) + 1;

      if (log.result === AuditResult.BLOCKED) {
        blockedByIp[log.ip] = (blockedByIp[log.ip] || 0) + 1;
      }

      if (log.eventType === AuditEventType.LOGIN_FAILED) {
        failedLogins++;
      }
    }

    const topBlockedIps = Object.entries(blockedByIp)
      .map(([ip, count]) => ({ ip, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

    return {
      totalEvents: logs.length,
      eventsByType,
      eventsBySeverity,
      topBlockedIps,
      failedLogins,
    };
  }

  /**
   * 添加事件监听器
   */
  on(eventType: AuditEventType, listener: (entry: AuditLogEntry) => void): () => void {
    if (!this.listeners.has(eventType)) {
      this.listeners.set(eventType, new Set());
    }
    this.listeners.get(eventType)!.add(listener);

    return () => {
      this.listeners.get(eventType)?.delete(listener);
    };
  }

  /**
   * 获取默认严重级别
   */
  private getDefaultSeverity(eventType: AuditEventType): AuditSeverity {
    if (
      eventType === AuditEventType.INTRUSION_ATTEMPT ||
      eventType === AuditEventType.CSRF_ATTACK ||
      eventType === AuditEventType.XSS_ATTACK ||
      eventType === AuditEventType.SQL_INJECTION_ATTEMPT
    ) {
      return AuditSeverity.CRITICAL;
    }
    if (
      eventType === AuditEventType.LOGIN_FAILED ||
      eventType === AuditEventType.SUSPICIOUS_ACTIVITY ||
      eventType === AuditEventType.ACCOUNT_LOCKED ||
      eventType === AuditEventType.PASSWORD_CHANGE
    ) {
      return AuditSeverity.WARNING;
    }
    return AuditSeverity.INFO;
  }
}

// ===========================================
// 导出单例
// ===========================================

export const auditLog = new AuditLogService();

export default {
  auditLog,
  AuditEventType,
  AuditSeverity,
  AuditResult,
  AuditLogEntry,
  AuditLogFilter,
  IpAccessControl,
};
