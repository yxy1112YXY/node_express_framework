/**
 * 依赖注入容器 (DI Container)
 * 支持构造函数注入、工厂函数、单例模式
 * 基于最新 Clean Architecture 最佳实践
 */

import { logger } from '../utils/logger.js';

// ===========================================
// 类型定义
// ===========================================

export type Lifetime = 'singleton' | 'transient' | 'request';
export type ResolveCallback<T> = (container: DIContainer) => T;

export interface Registration<T> {
  instance?: T;
  lifetime: Lifetime;
  factory: ResolveCallback<T>;
  dependencies: string[];
}

export interface InjectionToken<T> {
  __token: T;
}

// ===========================================
// 依赖解析器
// ===========================================

export function createInjectionToken<T>(name: string): InjectionToken<T> {
  return { __token: undefined as unknown as T, name } as any;
}

// ===========================================
// DI 容器实现
// ===========================================

class DIContainerImpl {
  private registrations = new Map<string | symbol, Registration<any>>();
  private singletons = new Map<string | symbol, any>();
  private readonly requestId: string;

  constructor(requestId?: string) {
    this.requestId = requestId || `req_${Date.now()}_${Math.random().toString(36).substring(7)}`;
  }

  /**
   * 注册依赖
   */
  register<T>(
    token: string | symbol,
    factory: ResolveCallback<T>,
    lifetime: Lifetime = 'singleton'
  ): this {
    this.registrations.set(token, {
      lifetime,
      factory,
      dependencies: [],
    });
    return this;
  }

  /**
   * 注册单例
   */
  registerSingleton<T>(
    token: string | symbol,
    factory: ResolveCallback<T>
  ): this {
    return this.register(token, factory, 'singleton');
  }

  /**
   * 注册瞬态 (每次解析创建新实例)
   */
  registerTransient<T>(
    token: string | symbol,
    factory: ResolveCallback<T>
  ): this {
    return this.register(token, factory, 'transient');
  }

  /**
   * 注册请求作用域实例
   */
  registerRequest<T>(
    token: string | symbol,
    factory: ResolveCallback<T>
  ): this {
    return this.register(token, factory, 'request');
  }

  /**
   * 解析依赖
   */
  resolve<T>(token: string | symbol): T {
    const registration = this.registrations.get(token);

    if (!registration) {
      throw new Error(`Dependency not found: ${String(token)}`);
    }

    // 检查实例缓存
    if (registration.lifetime === 'singleton') {
      if (!this.registrations.get(token)!.instance) {
        this.registrations.get(token)!.instance = this.instantiate(registration);
      }
      return this.registrations.get(token)!.instance;
    }

    if (registration.lifetime === 'request') {
      const cacheKey = `${this.requestId}:${String(token)}`;
      if (!this.singletons.has(cacheKey)) {
        this.singletons.set(cacheKey, this.instantiate(registration));
      }
      return this.singletons.get(cacheKey);
    }

    // transient: 每次创建新实例
    return this.instantiate(registration);
  }

  /**
   * 检查是否已注册
   */
  isRegistered(token: string | symbol): boolean {
    return this.registrations.has(token);
  }

  /**
   * 实例化依赖
   */
  private instantiate<T>(registration: Registration<T>): T {
    try {
      const instance = registration.factory(this);
      return instance;
    } catch (error) {
      logger.error({ error, token: registration }, 'Failed to instantiate dependency');
      throw error;
    }
  }

  /**
   * 清空请求作用域缓存
   */
  clearRequestScope(): void {
    for (const key of this.singletons.keys()) {
      if (String(key).startsWith(this.requestId)) {
        this.singletons.delete(key);
      }
    }
  }

  /**
   * 清空所有缓存
   */
  reset(): void {
    this.singletons.clear();
    for (const reg of this.registrations.values()) {
      reg.instance = undefined;
    }
  }
}

// ===========================================
// 全局容器注册表
// ===========================================

class ContainerRegistry {
  private globalContainer: DIContainerImpl;
  private requestContainers = new Map<string, DIContainerImpl>();

  constructor() {
    this.globalContainer = new DIContainerImpl('global');
  }

  /**
   * 获取全局容器
   */
  getGlobal(): DIContainerImpl {
    return this.globalContainer;
  }

  /**
   * 获取或创建请求容器
   */
  getRequestContainer(requestId: string): DIContainerImpl {
    if (!this.requestContainers.has(requestId)) {
      const container = new DIContainerImpl(requestId);
      // 从全局容器继承注册
      for (const [token, reg] of this.globalContainer['registrations']) {
        container.register(token, reg.factory, reg.lifetime);
      }
      this.requestContainers.set(requestId, container);
    }
    return this.requestContainers.get(requestId)!;
  }

  /**
   * 释放请求容器
   */
  releaseRequestContainer(requestId: string): void {
    const container = this.requestContainers.get(requestId);
    if (container) {
      container.clearRequestScope();
      this.requestContainers.delete(requestId);
    }
  }

  /**
   * 清空所有容器
   */
  clear(): void {
    this.globalContainer.reset();
    this.requestContainers.clear();
  }
}

export const containerRegistry = new ContainerRegistry();
export const globalContainer = containerRegistry.getGlobal();

// ===========================================
// 便捷装饰器和工具
// ===========================================

/**
 * 注入装饰器工厂
 */
export function inject<T>(token: string | symbol) {
  return function (target: any, propertyKey: string, parameterIndex: number) {
    if (!target.__injections) {
      target.__injections = [];
    }
    target.__injections.push({ index: parameterIndex, token });
  };
}

/**
 * 延迟解析属性
 */
export class Lazy<T> {
  private instance?: T;
  private resolver: () => T;

  constructor(private container: DIContainerImpl, token: string | symbol) {
    this.resolver = () => container.resolve<T>(token);
  }

  get value(): T {
    if (!this.instance) {
      this.instance = this.resolver();
    }
    return this.instance;
  }
}

// ===========================================
// 导出
// ===========================================

export const container = globalContainer;

export function getContainer(): DIContainerImpl {
  return containerRegistry.getGlobal();
}

export function getRequestContainer(requestId: string): DIContainerImpl {
  return containerRegistry.getRequestContainer(requestId);
}

export function releaseRequestContainer(requestId: string): void {
  containerRegistry.releaseRequestContainer(requestId);
}

export default {
  container,
  getContainer,
  getRequestContainer,
  releaseRequestContainer,
  createInjectionToken,
  inject,
  Lazy,
};
