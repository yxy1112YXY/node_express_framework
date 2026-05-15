/**
 * 分布式追踪模块
 * 集成 OpenTelemetry，自动传播 trace context
 */

import { Request, Response, NextFunction } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { logger } from '../utils/logger.js';

// ===========================================
// 类型定义
// ===========================================

export interface TraceContext {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  sampled: boolean;
  baggage?: Record<string, string>;
}

export interface Span {
  id: string;
  traceId: string;
  parentId?: string;
  name: string;
  startTime: number;
  endTime?: number;
  duration?: number;
  status: SpanStatus;
  attributes: Record<string, unknown>;
  events: SpanEvent[];
  service: string;
}

export enum SpanStatus {
  OK = 'ok',
  ERROR = 'error',
  TIMEOUT = 'timeout',
}

export interface SpanEvent {
  name: string;
  timestamp: number;
  attributes?: Record<string, unknown>;
}

export interface TracerOptions {
  serviceName: string;
  serviceVersion?: string;
  exporter?: TraceExporter;
  samplingRate?: number;
}

// ===========================================
// 追踪导出器接口
// ===========================================

export interface TraceExporter {
  export(spans: Span[]): Promise<void>;
}

// ===========================================
// 内存导出器
// ===========================================

class MemoryExporter implements TraceExporter {
  private spans: Span[] = [];
  private maxSpans = 1000;

  async export(spans: Span[]): Promise<void> {
    this.spans.push(...spans);

    // 限制内存中的 span 数量
    if (this.spans.length > this.maxSpans) {
      this.spans = this.spans.slice(-this.maxSpans);
    }
  }

  getSpans(): Span[] {
    return this.spans;
  }

  clear(): void {
    this.spans = [];
  }
}

// ===========================================
// 追踪器
// ===========================================

class Tracer {
  private serviceName: string;
  private serviceVersion?: string;
  private exporter: TraceExporter;
  private samplingRate: number;
  private activeSpans = new Map<string, Span>();
  private contextMap = new Map<string, TraceContext>();

  constructor(options: TracerOptions) {
    this.serviceName = options.serviceName;
    this.serviceVersion = options.serviceVersion;
    this.exporter = options.exporter || new MemoryExporter();
    this.samplingRate = options.samplingRate || 1.0; // 100% 采样
  }

  /**
   * 生成 trace ID
   */
  generateTraceId(): string {
    return uuidv4().replace(/-/g, '');
  }

  /**
   * 生成 span ID
   */
  generateSpanId(): string {
    return uuidv4().replace(/-/g, '').substring(0, 16);
  }

  /**
   * 提取 trace context 从请求头
   */
  extractContext(req: Request): TraceContext {
    const traceId = (req.headers['x-trace-id'] as string) || this.generateTraceId();
    const spanId = this.generateSpanId();
    const parentSpanId = req.headers['x-span-id'] as string;
    const sampled = req.headers['x-sampled'] !== '0';

    return {
      traceId,
      spanId,
      parentSpanId,
      sampled,
      baggage: {},
    };
  }

  /**
   * 开始 span
   */
  startSpan(
    name: string,
    context?: TraceContext,
    attributes?: Record<string, unknown>
  ): Span {
    const traceId = context?.traceId || this.generateTraceId();
    const spanId = this.generateSpanId();

    const span: Span = {
      id: spanId,
      traceId,
      parentId: context?.spanId,
      name,
      startTime: Date.now(),
      status: SpanStatus.OK,
      attributes: {
        'service.name': this.serviceName,
        'service.version': this.serviceVersion,
        ...attributes,
      },
      events: [],
      service: this.serviceName,
    };

    this.activeSpans.set(spanId, span);

    return span;
  }

  /**
   * 结束 span
   */
  endSpan(span: Span, status: SpanStatus = SpanStatus.OK, error?: Error): void {
    span.endTime = Date.now();
    span.duration = span.endTime - span.startTime;
    span.status = status;

    if (error) {
      span.attributes['error'] = true;
      span.attributes['error.message'] = error.message;
      span.attributes['error.stack'] = error.stack;
    }

    // 导出 span
    this.exporter.export([span]).catch((err) => {
      logger.error({ error: err }, 'Failed to export span');
    });

    this.activeSpans.delete(span.id);
  }

  /**
   * 添加 span 属性
   */
  setSpanAttributes(span: Span, attributes: Record<string, unknown>): void {
    span.attributes = { ...span.attributes, ...attributes };
  }

  /**
   * 添加 span 事件
   */
  addSpanEvent(span: Span, name: string, attributes?: Record<string, unknown>): void {
    span.events.push({
      name,
      timestamp: Date.now(),
      attributes,
    });
  }

  /**
   * 创建追踪中间件
   */
  middleware() {
    return (req: Request, res: Response, next: NextFunction): void => {
      const context = this.extractContext(req);
      const span = this.startSpan(`${req.method} ${req.path}`, context, {
        'http.method': req.method,
        'http.url': req.url,
        'http.target': req.path,
        'http.host': req.get('host'),
        'http.user_agent': req.get('user-agent'),
        'http.scheme': req.protocol,
      });

      // 将 span 和 context 附加到请求
      (req as any).traceContext = context;
      (req as any).span = span;

      // 添加响应头
      res.setHeader('X-Trace-Id', context.traceId);
      res.setHeader('X-Span-Id', span.id);

      // 记录响应
      res.on('finish', () => {
        this.setSpanAttributes(span, {
          'http.status_code': res.statusCode,
          'http.response_content_length': res.get('content-length'),
        });

        const status = res.statusCode >= 400 ? SpanStatus.ERROR : SpanStatus.OK;
        this.endSpan(span, status);

        logger.debug({
          traceId: context.traceId,
          spanId: span.id,
          duration: span.duration,
          statusCode: res.statusCode,
        }, 'Request traced');
      });

      next();
    };
  }

  /**
   * 追踪函数
   */
  trace<T>(
    name: string,
    fn: (span: Span) => Promise<T>,
    attributes?: Record<string, unknown>
  ): Promise<T> {
    const span = this.startSpan(name, undefined, attributes);

    return fn(span)
      .then((result) => {
        this.endSpan(span);
        return result;
      })
      .catch((error) => {
        this.endSpan(span, SpanStatus.ERROR, error);
        throw error;
      });
  }

  /**
   * 获取活跃 span
   */
  getActiveSpan(): Span | undefined {
    return this.activeSpans.values().next().value;
  }

  /**
   * 获取追踪统计
   */
  getStats(): {
    activeSpans: number;
    exportedSpans: number;
  } {
    const memoryExporter = this.exporter as MemoryExporter;
    return {
      activeSpans: this.activeSpans.size,
      exportedSpans: memoryExporter?.getSpans()?.length || 0,
    };
  }
}

// ===========================================
// 创建追踪器实例
// ===========================================

export const tracer = new Tracer({
  serviceName: process.env.APP_NAME || 'express-app',
  serviceVersion: process.env.npm_package_version,
  samplingRate: parseFloat(process.env.TRACING_SAMPLING_RATE || '1.0'),
});

// ===========================================
// 便捷函数
// ===========================================

export function trace<T>(
  name: string,
  fn: (span: Span) => Promise<T>,
  attributes?: Record<string, unknown>
): Promise<T> {
  return tracer.trace(name, fn, attributes);
}

export function createSpan(name: string, attributes?: Record<string, unknown>): Span {
  return tracer.startSpan(name, undefined, attributes);
}

export function endSpan(span: Span, status?: SpanStatus, error?: Error): void {
  tracer.endSpan(span, status, error);
}

export function addSpanEvent(span: Span, name: string, attributes?: Record<string, unknown>): void {
  tracer.addSpanEvent(span, name, attributes);
}

export function getActiveSpan(): Span | undefined {
  return tracer.getActiveSpan();
}

export default {
  tracer,
  trace,
  createSpan,
  endSpan,
  addSpanEvent,
  getActiveSpan,
  Tracer,
};
