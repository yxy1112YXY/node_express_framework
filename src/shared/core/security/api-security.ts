/**
 * API 安全增强模块
 * 实现 HMAC 请求签名、时间戳防重放、API 密钥轮换
 */

import { Request, Response, NextFunction } from 'express';
import { createHmac, randomBytes } from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import { logger } from '../utils/logger.js';
import { config } from '../config/env.js';

// ===========================================
// 类型定义
// ===========================================

export interface ApiKey {
  keyId: string;
  keySecret: string;
  name: string;
  userId?: string;
  permissions: string[];
  rateLimit: number;
  expiresAt?: number;
  createdAt: number;
  lastUsedAt?: number;
  isActive: boolean;
}

export interface SignatureParams {
  keyId: string;
  timestamp: string;
  nonce: string;
  signature: string;
  signatureMethod?: string;
}

export interface SignatureOptions {
  algorithm?: string;
  headers?: string[];
  timestampTolerance?: number; // 秒
  nonceSize?: number;
}

export interface ApiKeyManagerOptions {
  storage?: ApiKeyStorage;
  autoRotateDays?: number;
  maxKeysPerUser?: number;
}

// ===========================================
// API Key 存储接口
// ===========================================

export interface ApiKeyStorage {
  findByKeyId(keyId: string): Promise<ApiKey | null>;
  create(key: Omit<ApiKey, 'keyId' | 'keySecret' | 'createdAt'> & { keySecret: string }): Promise<ApiKey>;
  update(keyId: string, updates: Partial<ApiKey>): Promise<ApiKey | null>;
  delete(keyId: string): Promise<boolean>;
  listByUser(userId: string): Promise<ApiKey[]>;
  rotate(keyId: string): Promise<ApiKey | null>;
}

// ===========================================
// 内存存储实现
// ===========================================

class InMemoryApiKeyStorage implements ApiKeyStorage {
  private keys = new Map<string, ApiKey>();
  private keysByUser = new Map<string, Set<string>>();

  async findByKeyId(keyId: string): Promise<ApiKey | null> {
    return this.keys.get(keyId) || null;
  }

  async create(data: Omit<ApiKey, 'keyId' | 'keySecret' | 'createdAt'> & { keySecret: string }): Promise<ApiKey> {
    const keyId = `ak_${randomBytes(8).toString('hex')}`;
    const key: ApiKey = {
      ...data,
      keyId,
      keySecret: data.keySecret,
      createdAt: Date.now(),
    };

    this.keys.set(keyId, key);

    if (data.userId) {
      if (!this.keysByUser.has(data.userId)) {
        this.keysByUser.set(data.userId, new Set());
      }
      this.keysByUser.get(data.userId)!.add(keyId);
    }

    return key;
  }

  async update(keyId: string, updates: Partial<ApiKey>): Promise<ApiKey | null> {
    const key = this.keys.get(keyId);
    if (!key) return null;

    const updated = { ...key, ...updates };
    this.keys.set(keyId, updated);
    return updated;
  }

  async delete(keyId: string): Promise<boolean> {
    const key = this.keys.get(keyId);
    if (!key) return false;

    if (key.userId) {
      this.keysByUser.get(key.userId)?.delete(keyId);
    }

    return this.keys.delete(keyId);
  }

  async listByUser(userId: string): Promise<ApiKey[]> {
    const keyIds = this.keysByUser.get(userId);
    if (!keyIds) return [];

    return Array.from(keyIds)
      .map((keyId) => this.keys.get(keyId)!)
      .filter(Boolean);
  }

  async rotate(keyId: string): Promise<ApiKey | null> {
    const key = this.keys.get(keyId);
    if (!key) return null;

    const newSecret = randomBytes(32).toString('hex');
    const updated = {
      ...key,
      keySecret: newSecret,
      lastUsedAt: undefined,
    };

    this.keys.set(keyId, updated);
    return updated;
  }
}

// ===========================================
// HMAC 签名服务
// ===========================================

class SignatureService {
  private readonly algorithm: string;
  private readonly headers: string[];
  private readonly timestampTolerance: number;
  private readonly nonceSize: number;

  constructor(options: SignatureOptions = {}) {
    this.algorithm = options.algorithm || 'sha256';
    this.headers = options.headers || ['date', 'host', 'request-line'];
    this.timestampTolerance = options.timestampTolerance || 300; // 5分钟
    this.nonceSize = options.nonceSize || 16;
  }

  /**
   * 生成签名
   */
  generateSignature(
    method: string,
    path: string,
    query: Record<string, string>,
    headers: Record<string, string | undefined>,
    secret: string,
    timestamp?: string,
    nonce?: string
  ): { signature: string; timestamp: string; nonce: string } {
    const ts = timestamp || Math.floor(Date.now() / 1000).toString();
    const non = nonce || randomBytes(this.nonceSize).toString('hex');

    const stringToSign = this.buildStringToSign(method, path, query, headers, ts, non);
    const signature = this.computeSignature(stringToSign, secret);

    return { signature, timestamp: ts, nonce: non };
  }

  /**
   * 验证签名
   */
  verifySignature(
    params: SignatureParams,
    method: string,
    path: string,
    query: Record<string, string>,
    headers: Record<string, string | undefined>,
    secret: string
  ): { valid: boolean; reason?: string } {
    // 验证时间戳
    const timestamp = parseInt(params.timestamp, 10);
    const now = Math.floor(Date.now() / 1000);

    if (isNaN(timestamp)) {
      return { valid: false, reason: 'Invalid timestamp format' };
    }

    if (Math.abs(now - timestamp) > this.timestampTolerance) {
      return { valid: false, reason: 'Timestamp expired or too far in future' };
    }

    // 生成预期签名
    const { signature } = this.generateSignature(
      method,
      path,
      query,
      headers,
      secret,
      params.timestamp,
      params.nonce
    );

    // 验证签名
    const expectedSignature = Buffer.from(params.signature, 'hex');
    const actualSignature = Buffer.from(signature, 'hex');

    if (!this.constantTimeCompare(expectedSignature, actualSignature)) {
      return { valid: false, reason: 'Signature mismatch' };
    }

    return { valid: true };
  }

  /**
   * 构建签名字符串
   */
  private buildStringToSign(
    method: string,
    path: string,
    query: Record<string, string>,
    headers: Record<string, string | undefined>,
    timestamp: string,
    nonce: string
  ): string {
    const parts: string[] = [
      `timestamp: ${timestamp}`,
      `nonce: ${nonce}`,
      `method: ${method.toUpperCase()}`,
      `path: ${path}`,
    ];

    // 添加查询参数
    if (Object.keys(query).length > 0) {
      const sortedQuery = Object.keys(query)
        .sort()
        .map((k) => `${k}=${query[k]}`)
        .join('&');
      parts.push(`query: ${sortedQuery}`);
    }

    return parts.join('\n');
  }

  /**
   * 计算签名
   */
  private computeSignature(data: string, secret: string): string {
    const hmac = createHmac(this.algorithm, secret);
    hmac.update(data);
    return hmac.digest('hex');
  }

  /**
   * 常数时间比较（防止时序攻击）
   */
  private constantTimeCompare(a: Buffer, b: Buffer): boolean {
    if (a.length !== b.length) return false;

    let result = 0;
    for (let i = 0; i < a.length; i++) {
      result |= a[i] ^ b[i];
    }
    return result === 0;
  }
}

// ===========================================
// API Key 管理器
// ===========================================

class ApiKeyManager {
  private storage: ApiKeyStorage;
  private signatureService: SignatureService;
  private usedNonces = new Map<string, Set<string>>(); // keyId -> Set<nonce>
  private readonly nonceExpiry = 600000; // 10分钟

  constructor(options: ApiKeyManagerOptions = {}) {
    this.storage = options.storage || new InMemoryApiKeyStorage();
    this.signatureService = new SignatureService({
      timestampTolerance: 300,
      nonceSize: 16,
    });
  }

  /**
   * 创建 API Key
   */
  async createKey(
    name: string,
    permissions: string[] = [],
    userId?: string,
    options: { rateLimit?: number; expiresInDays?: number } = {}
  ): Promise<{ key: ApiKey; secret: string }> {
    const keySecret = randomBytes(32).toString('hex');

    const key = await this.storage.create({
      name,
      permissions,
      userId,
      rateLimit: options.rateLimit || 100,
      expiresAt: options.expiresInDays
        ? Date.now() + options.expiresInDays * 24 * 60 * 60 * 1000
        : undefined,
      isActive: true,
      keySecret,
    });

    return { key, secret: keySecret };
  }

  /**
   * 获取 API Key
   */
  async getKey(keyId: string): Promise<ApiKey | null> {
    return this.storage.findByKeyId(keyId);
  }

  /**
   * 验证请求签名
   */
  async verifyRequest(
    req: Request,
    params: SignatureParams
  ): Promise<{ valid: boolean; reason?: string; key?: ApiKey }> {
    // 获取 API Key
    const key = await this.storage.findByKeyId(params.keyId);
    if (!key) {
      return { valid: false, reason: 'API key not found' };
    }

    // 检查 key 状态
    if (!key.isActive) {
      return { valid: false, reason: 'API key is inactive' };
    }

    if (key.expiresAt && key.expiresAt < Date.now()) {
      return { valid: false, reason: 'API key has expired' };
    }

    // 检查 nonce (防止重放)
    if (!this.checkNonce(key.keyId, params.nonce)) {
      return { valid: false, reason: 'Nonce already used' };
    }

    // 验证签名
    const headers: Record<string, string | undefined> = {
      host: req.get('host'),
      date: req.get('date'),
      'user-agent': req.get('user-agent'),
    };

    const result = this.signatureService.verifySignature(
      params,
      req.method,
      req.path,
      req.query as Record<string, string>,
      headers,
      key.keySecret
    );

    if (!result.valid) {
      logger.warn(
        { keyId: params.keyId, reason: result.reason, ip: req.ip },
        'API signature verification failed'
      );
      return result;
    }

    // 更新最后使用时间
    await this.storage.update(key.keyId, { lastUsedAt: Date.now() });

    return { valid: true, key };
  }

  /**
   * 检查 Nonce
   */
  private checkNonce(keyId: string, nonce: string): boolean {
    if (!this.usedNonces.has(keyId)) {
      this.usedNonces.set(keyId, new Set());
    }

    const nonces = this.usedNonces.get(keyId)!;

    if (nonces.has(nonce)) {
      return false;
    }

    nonces.add(nonce);

    // 清理过期 nonce
    if (nonces.size > 10000) {
      const toDelete = Array.from(nonces).slice(0, 5000);
      toDelete.forEach((n) => nonces.delete(n));
    }

    return true;
  }

  /**
   * 轮换 API Key
   */
  async rotateKey(keyId: string): Promise<{ key: ApiKey; newSecret: string } | null> {
    const key = await this.rotateKey(keyId);
    if (!key) return null;

    return { key, newSecret: key.keySecret };
  }

  /**
   * 停用 API Key
   */
  async deactivateKey(keyId: string): Promise<boolean> {
    const result = await this.storage.update(keyId, { isActive: false });
    return !!result;
  }

  /**
   * 获取用户的 Keys
   */
  async getUserKeys(userId: string): Promise<ApiKey[]> {
    return this.storage.listByUser(userId);
  }
}

// ===========================================
// 签名中间件
// ===========================================

export function signatureMiddleware(
  apiKeyManager: ApiKeyManager,
  options: { required?: boolean } = {}
) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    // 检查是否提供了签名参数
    const keyId = req.query.keyId as string || req.headers['x-api-key'] as string;
    const timestamp = req.query.timestamp as string || req.headers['x-timestamp'] as string;
    const nonce = req.query.nonce as string || req.headers['x-nonce'] as string;
    const signature = req.query.signature as string || req.headers['x-signature'] as string;

    // 如果没有签名参数且不是必需的，直接跳过
    if (!keyId && !options.required) {
      return next();
    }

    // 验证必需参数
    if (!keyId || !timestamp || !nonce || !signature) {
      res.status(401).json({
        success: false,
        error: {
          code: 'MISSING_SIGNATURE_PARAMS',
          message: 'Missing required signature parameters',
        },
      });
      return;
    }

    // 验证签名
    const result = await apiKeyManager.verifyRequest(req, {
      keyId,
      timestamp,
      nonce,
      signature,
    });

    if (!result.valid) {
      res.status(401).json({
        success: false,
        error: {
          code: 'INVALID_SIGNATURE',
          message: result.reason,
        },
      });
      return;
    }

    // 将 key 信息附加到请求
    (req as any).apiKey = result.key;

    next();
  };
}

// ===========================================
// 导出
// ===========================================

export const apiKeyManager = new ApiKeyManager();
export const signatureService = new SignatureService();

export function createHmacSignature(
  data: string,
  secret: string,
  algorithm = 'sha256'
): string {
  return createHmac(algorithm, secret).update(data).digest('hex');
}

export function verifyHmacSignature(
  data: string,
  signature: string,
  secret: string,
  algorithm = 'sha256'
): boolean {
  const expected = createHmac(algorithm, secret).update(data).digest('hex');
  return Buffer.from(expected, 'hex').equals(Buffer.from(signature, 'hex'));
}

export default {
  apiKeyManager,
  signatureService,
  signatureMiddleware,
  createHmacSignature,
  verifyHmacSignature,
};
