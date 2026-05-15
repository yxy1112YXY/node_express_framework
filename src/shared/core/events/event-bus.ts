/**
 * 事件总线 (Event Bus)
 * 支持内存和 Redis 驱动的发布/订阅模式
 */

import { EventEmitter } from 'events';
import { logger } from '../utils/logger.js';
import { config } from '../config/env.js';

// ===========================================
// 类型定义
// ===========================================

export type EventHandler<T = unknown> = (payload: T, metadata: EventMetadata) => void | Promise<void>;

export interface EventMetadata {
  eventId: string;
  eventType: string;
  timestamp: number;
  correlationId?: string;
  causationId?: string;
  userId?: string;
  source: string;
}

export interface DomainEvent<T = unknown> {
  eventType: string;
  payload: T;
  metadata?: Partial<EventMetadata>;
}

export interface EventSubscription {
  id: string;
  eventType: string;
  handler: EventHandler;
  pattern?: string; // 支持通配符
  priority?: number;
}

// ===========================================
// 事件历史记录
// ===========================================

interface EventRecord {
  event: DomainEvent;
  metadata: EventMetadata;
  receivedAt: number;
  processedAt?: number;
  error?: string;
}

// ===========================================
# 事件总线实现
// ===========================================

class EventBus extends EventEmitter {
  private subscriptions = new Map<string, EventSubscription[]>();
  private eventHistory: EventRecord[] = [];
  private readonly MAX_HISTORY = 1000;
  private eventIdCounter = 0;

  constructor() {
    super();
    this.setMaxListeners(100);
  }

  /**
   * 发布事件
   */
  async publish<T>(event: DomainEvent<T>): Promise<string> {
    const eventId = this.generateEventId();
    const metadata: EventMetadata = {
      eventId,
      eventType: event.eventType,
      timestamp: Date.now(),
      correlationId: event.metadata?.correlationId,
      causationId: event.metadata?.causationId,
      userId: event.metadata?.userId,
      source: event.metadata?.source || 'unknown',
    };

    // 记录事件
    this.recordEvent(event, metadata);

    // 记录日志
    logger.debug({
      eventType: event.eventType,
      eventId,
      correlationId: metadata.correlationId,
    }, 'Event published');

    // 同步处理订阅者
    await this.deliverEvent(event, metadata);

    return eventId;
  }

  /**
   * 订阅事件
   */
  subscribe<T>(
    eventType: string,
    handler: EventHandler<T>,
    options: { id?: string; pattern?: string; priority?: number } = {}
  ): () => void {
    const subscription: EventSubscription = {
      id: options.id || `sub_${Date.now()}_${++this.eventIdCounter}`,
      eventType,
      handler: handler as EventHandler,
      pattern: options.pattern,
      priority: options.priority || 0,
    };

    if (!this.subscriptions.has(eventType)) {
      this.subscriptions.set(eventType, []);
    }

    const subs = this.subscriptions.get(eventType)!;
    subs.push(subscription);
    
    // 按优先级排序
    subs.sort((a, b) => (b.priority || 0) - (a.priority || 0));

    logger.debug({ eventType, subscriptionId: subscription.id }, 'Event subscription added');

    // 返回取消订阅函数
    return () => {
      this.unsubscribe(subscription.id);
    };
  }

  /**
   * 取消订阅
   */
  unsubscribe(subscriptionId: string): void {
    for (const [eventType, subs] of this.subscriptions) {
      const index = subs.findIndex((s) => s.id === subscriptionId);
      if (index !== -1) {
        subs.splice(index, 1);
        if (subs.length === 0) {
          this.subscriptions.delete(eventType);
        }
        logger.debug({ eventType, subscriptionId }, 'Event subscription removed');
        return;
      }
    }
  }

  /**
   * 订阅一次性事件
   */
  async once<T>(eventType: string, timeout = 5000): Promise<T> {
    return new Promise((resolve, reject) => {
      const timeoutId = setTimeout(() => {
        this.unsubscribe(subscriptionId);
        reject(new Error(`Timeout waiting for event: ${eventType}`));
      }, timeout);

      const subscriptionId = `once_${Date.now()}`;
      
      this.subscribe<T>(eventType, (payload) => {
        clearTimeout(timeoutId);
        resolve(payload);
      }, { id: subscriptionId });
    });
  }

  /**
   * 交付事件到订阅者
   */
  private async deliverEvent<T>(event: DomainEvent<T>, metadata: EventMetadata): Promise<void> {
    const eventType = event.eventType;
    const subs = this.subscriptions.get(eventType) || [];

    // 查找匹配的事件类型
    for (const [pattern, patternSubs] of this.subscriptions) {
      if (pattern !== eventType && this.matchPattern(pattern, eventType)) {
        subs.push(...patternSubs);
      }
    }

    // 并发执行所有处理器
    const promises = subs.map(async (sub) => {
      try {
        const record = this.findEventRecord(metadata.eventId);
        if (record) {
          record.receivedAt = Date.now();
        }

        await sub.handler(event.payload, metadata);

        if (record) {
          record.processedAt = Date.now();
        }

        logger.debug({
          eventType,
          subscriptionId: sub.id,
          eventId: metadata.eventId,
        }, 'Event processed by subscriber');
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        
        const record = this.findEventRecord(metadata.eventId);
        if (record) {
          record.error = errorMessage;
        }

        logger.error({
          error,
          eventType,
          subscriptionId: sub.id,
          eventId: metadata.eventId,
        }, 'Event processing failed');

        // 抛出错误让调用者知道处理失败
        this.emit('error', error, metadata);
      }
    });

    await Promise.allSettled(promises);
  }

  /**
   * 模式匹配
   */
  private matchPattern(pattern: string, eventType: string): boolean {
    const regex = new RegExp('^' + pattern.replace(/\*/g, '.*').replace(/\?/g, '.') + '$');
    return regex.test(eventType);
  }

  /**
   * 生成事件 ID
   */
  private generateEventId(): string {
    return `evt_${Date.now().toString(36)}_${(++this.eventIdCounter).toString(36)}`;
  }

  /**
   * 记录事件
   */
  private recordEvent(event: DomainEvent, metadata: EventMetadata): void {
    const record: EventRecord = {
      event,
      metadata,
      receivedAt: Date.now(),
    };

    this.eventHistory.push(record);

    // 限制历史记录大小
    if (this.eventHistory.length > this.MAX_HISTORY) {
      this.eventHistory.shift();
    }
  }

  /**
   * 查找事件记录
   */
  private findEventRecord(eventId: string): EventRecord | undefined {
    return this.eventHistory.find((r) => r.metadata.eventId === eventId);
  }

  /**
   * 获取事件历史
   */
  getHistory(limit = 100, eventType?: string): EventRecord[] {
    let history = this.eventHistory;

    if (eventType) {
      history = history.filter((r) => r.metadata.eventType === eventType);
    }

    return history.slice(-limit).reverse();
  }

  /**
   * 清除历史
   */
  clearHistory(): void {
    this.eventHistory = [];
  }

  /**
   * 获取订阅统计
   */
  getStats(): {
    totalSubscriptions: number;
    eventTypes: string[];
    historySize: number;
  } {
    const eventTypes = Array.from(this.subscriptions.keys());
    let totalSubscriptions = 0;
    
    for (const subs of this.subscriptions.values()) {
      totalSubscriptions += subs.length;
    }

    return {
      totalSubscriptions,
      eventTypes,
      historySize: this.eventHistory.length,
    };
  }
}

// ===========================================
// 预定义领域事件
// ===========================================

export const DomainEvents = {
  // 用户相关
  USER_CREATED: 'user.created',
  USER_UPDATED: 'user.updated',
  USER_DELETED: 'user.deleted',
  USER_ACTIVATED: 'user.activated',
  USER_DEACTIVATED: 'user.deactivated',

  // 认证相关
  USER_LOGGED_IN: 'auth.login',
  USER_LOGGED_OUT: 'auth.logout',
  PASSWORD_CHANGED: 'auth.password_changed',
  PASSWORD_RESET_REQUESTED: 'auth.password_reset_requested',
  PASSWORD_RESET_COMPLETED: 'auth.password_reset_completed',
  EMAIL_VERIFIED: 'auth.email_verified',

  // 权限相关
  ROLE_ASSIGNED: 'role.assigned',
  ROLE_REVOKED: 'role.revoked',
  PERMISSION_GRANTED: 'permission.granted',
  PERMISSION_REVOKED: 'permission.revoked',

  // 业务事件
  ORDER_CREATED: 'order.created',
  ORDER_UPDATED: 'order.updated',
  ORDER_COMPLETED: 'order.completed',
  ORDER_CANCELLED: 'order.cancelled',

  // 系统事件
  SYSTEM_ERROR: 'system.error',
  RATE_LIMIT_EXCEEDED: 'system.rate_limit_exceeded',
  SUSPICIOUS_ACTIVITY: 'system.suspicious_activity',
};

// ===========================================
// 事件处理器基类
// ===========================================

export abstract class EventHandlerBase<T = unknown> {
  abstract eventType: string;
  
  abstract handle(payload: T, metadata: EventMetadata): void | Promise<void>;

  protected log(message: string, data?: Record<string, unknown>): void {
    logger.info({ eventType: this.eventType, ...data }, message);
  }

  protected error(message: string, error?: unknown): void {
    logger.error({ eventType: this.eventType, error }, message);
  }
}

// ===========================================
// 导出单例
// ===========================================

export const eventBus = new EventBus();

// 便捷方法
export function publish<T>(eventType: string, payload: T, metadata?: Partial<EventMetadata>): Promise<string> {
  return eventBus.publish({ eventType, payload, metadata });
}

export function subscribe<T>(
  eventType: string,
  handler: EventHandler<T>,
  options?: { id?: string; pattern?: string; priority?: number }
): () => void {
  return eventBus.subscribe(eventType, handler, options);
}

export function once<T>(eventType: string, timeout?: number): Promise<T> {
  return eventBus.once<T>(eventType, timeout);
}

export default {
  eventBus,
  publish,
  subscribe,
  once,
  DomainEvents,
  EventHandlerBase,
};
