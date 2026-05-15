/**
 * WebSocket 模块 - 实时通信
 * 支持房间管理、事件广播、心跳检测、消息队列
 */

import { Server as HTTPServer } from 'http';
import { WebSocketServer, WebSocket as WSWebSocket, RawData } from 'ws';
import { IncomingMessage } from 'http';
import { URL } from 'url';
import { config } from '../config/env.js';
import { logger } from '../utils/logger.js';
import { v4 as uuidv4 } from 'uuid';

// ===========================================
// 类型定义
// ===========================================

export interface WebSocketMessage<T = unknown> {
  type: string;
  payload?: T;
  id?: string;
  timestamp?: number;
}

export interface WebSocketClient {
  id: string;
  socket: WSWebSocket;
  userId?: string;
  roomIds: Set<string>;
  metadata: Record<string, unknown>;
  connectedAt: number;
  lastPingAt: number;
  isAlive: boolean;
}

export interface RoomOptions {
  maxClients?: number;
  broadcastToSelf?: boolean;
}

export interface WebSocketHandler {
  onConnect?: (client: WebSocketClient) => void | Promise<void>;
  onDisconnect?: (client: WebSocketClient, reason: string) => void | Promise<void>;
  onMessage?: (client: WebSocketClient, message: WebSocketMessage) => void | Promise<void>;
  onError?: (client: WebSocketClient, error: Error) => void;
  onAuth?: (client: WebSocketClient, token?: string) => Promise<boolean>;
}

export interface BroadcastOptions {
  roomId?: string;
  excludeClientId?: string;
  includeSelf?: boolean;
}

// ===========================================
// 房间管理
// ===========================================

class Room {
  public id: string;
  public clients = new Map<string, WebSocketClient>();
  public options: RoomOptions;
  public createdAt: number;

  constructor(id: string, options: RoomOptions = {}) {
    this.id = id;
    this.options = {
      maxClients: options.maxClients || Infinity,
      broadcastToSelf: options.broadcastToSelf ?? false,
    };
    this.createdAt = Date.now();
  }

  add(client: WebSocketClient): boolean {
    if (this.clients.size >= this.options.maxClients!) {
      return false;
    }
    this.clients.set(client.id, client);
    client.roomIds.add(this.id);
    return true;
  }

  remove(client: WebSocketClient): void {
    this.clients.delete(client.id);
    client.roomIds.delete(this.id);
  }

  broadcast(message: WebSocketMessage, excludeClientId?: string, includeSelf = false): void {
    const messageStr = JSON.stringify(message);
    
    for (const [clientId, client] of this.clients) {
      if (excludeClientId === clientId && !includeSelf) continue;
      
      if (client.isAlive && client.socket.readyState === WSWebSocket.OPEN) {
        client.socket.send(messageStr);
      }
    }
  }

  get size(): number {
    return this.clients.size;
  }

  isEmpty(): boolean {
    return this.clients.size === 0;
  }

  toJSON() {
    return {
      id: this.id,
      size: this.clients.size,
      maxClients: this.options.maxClients,
      createdAt: this.createdAt,
    };
  }
}

// ===========================================
// WebSocket 服务
// ===========================================

class WebSocketService {
  private wss: WebSocketServer | null = null;
  private clients = new Map<string, WebSocketClient>();
  private rooms = new Map<string, Room>();
  private handlers: WebSocketHandler = {};
  private pingInterval: NodeJS.Timeout | null = null;
  private readonly PING_INTERVAL = 30000; // 30秒
  private readonly PING_TIMEOUT = 10000; // 10秒
  private messageQueue = new Map<string, WebSocketMessage[]>();
  private readonly MAX_QUEUE_SIZE = 100;

  /**
   * 初始化 WebSocket 服务
   */
  initialize(server: HTTPServer, handlers: WebSocketHandler = {}): void {
    this.handlers = handlers;

    this.wss = new WebSocketServer({
      server,
      path: '/ws',
      clientTracking: false, // 使用自定义追踪
    });

    // 设置心跳
    this.startHeartbeat();

    this.wss.on('connection', (socket: WSWebSocket, request: IncomingMessage) => {
      this.handleConnection(socket, request);
    });

    this.wss.on('error', (error) => {
      logger.error({ error }, 'WebSocket server error');
    });

    logger.info('WebSocket server initialized');
  }

  /**
   * 处理新连接
   */
  private async handleConnection(socket: WSWebSocket, request: IncomingMessage): Promise<void> {
    const clientId = uuidv4();
    const url = new URL(request.url || '/', `http://${request.headers.host}`);
    const token = url.searchParams.get('token');

    // 创建客户端
    const client: WebSocketClient = {
      id: clientId,
      socket,
      roomIds: new Set(),
      metadata: {},
      connectedAt: Date.now(),
      lastPingAt: Date.now(),
      isAlive: true,
    };

    // 认证
    if (this.handlers.onAuth) {
      try {
        const authResult = await this.handlers.onAuth(client, token || undefined);
        if (!authResult) {
          this.sendToClient(client, { type: 'auth_failed', payload: { reason: 'Unauthorized' } });
          socket.close(4001, 'Unauthorized');
          return;
        }
      } catch (error) {
        logger.error({ error, clientId }, 'WebSocket auth error');
        socket.close(4002, 'Auth Error');
        return;
      }
    }

    // 存储客户端
    this.clients.set(clientId, client);

    // 设置事件监听
    socket.on('message', (data: RawData) => {
      this.handleMessage(client, data);
    });

    socket.on('pong', () => {
      client.lastPingAt = Date.now();
      client.isAlive = true;
    });

    socket.on('close', (code, reason) => {
      this.handleDisconnect(client, `Code: ${code}, Reason: ${reason.toString()}`);
    });

    socket.on('error', (error) => {
      logger.error({ error, clientId }, 'WebSocket client error');
      this.handlers.onError?.(client, error);
    });

    // 发送连接成功消息
    this.sendToClient(client, {
      type: 'connected',
      payload: { clientId, timestamp: Date.now() },
    });

    // 调用处理器
    this.handlers.onConnect?.(client);

    logger.info({ clientId, userId: client.userId }, 'WebSocket client connected');
  }

  /**
   * 处理消息
   */
  private async handleMessage(client: WebSocketClient, data: RawData): Promise<void> {
    try {
      const message: WebSocketMessage = JSON.parse(data.toString());

      // 添加元数据
      message.id = message.id || uuidv4();
      message.timestamp = Date.now();

      // 处理内置消息类型
      switch (message.type) {
        case 'ping':
          this.sendToClient(client, { type: 'pong', timestamp: Date.now() });
          return;

        case 'join_room':
          const roomId = message.payload as string;
          this.joinRoom(client, roomId);
          this.sendToClient(client, {
            type: 'room_joined',
            payload: { roomId },
          });
          return;

        case 'leave_room':
          const leaveRoomId = message.payload as string;
          this.leaveRoom(client, leaveRoomId);
          this.sendToClient(client, {
            type: 'room_left',
            payload: { roomId: leaveRoomId },
          });
          return;

        case 'leave_all_rooms':
          this.leaveAllRooms(client);
          this.sendToClient(client, { type: 'all_rooms_left' });
          return;

        case 'get_rooms':
          const rooms = this.getRoomList();
          this.sendToClient(client, {
            type: 'room_list',
            payload: { rooms },
          });
          return;

        case 'get_rooms_info':
          const roomsInfo = this.getRoomsInfo();
          this.sendToClient(client, {
            type: 'rooms_info',
            payload: { rooms: roomsInfo },
          });
          return;
      }

      // 调用自定义处理器
      await this.handlers.onMessage?.(client, message);
    } catch (error) {
      logger.error({ error, clientId: client.id }, 'Failed to parse WebSocket message');
      this.sendToClient(client, {
        type: 'error',
        payload: { message: 'Invalid message format' },
      });
    }
  }

  /**
   * 处理断开连接
   */
  private handleDisconnect(client: WebSocketClient, reason: string): void {
    // 从所有房间移除
    this.leaveAllRooms(client);

    // 从客户端列表移除
    this.clients.delete(client.id);

    // 清除消息队列
    this.messageQueue.delete(client.id);

    // 调用处理器
    this.handlers.onDisconnect?.(client, reason);

    logger.info({ clientId: client.id, userId: client.userId, reason }, 'WebSocket client disconnected');
  }

  /**
   * 启动心跳检测
   */
  private startHeartbeat(): void {
    this.pingInterval = setInterval(() => {
      const now = Date.now();

      for (const [clientId, client] of this.clients) {
        // 检查是否响应了上一个 ping
        if (!client.isAlive) {
          client.socket.terminate();
          this.handleDisconnect(client, 'Ping timeout');
          this.clients.delete(clientId);
          continue;
        }

        // 发送 ping
        client.isAlive = false;
        client.socket.ping();

        // 检查超时
        if (now - client.lastPingAt > this.PING_TIMEOUT) {
          client.socket.terminate();
          this.handleDisconnect(client, 'Connection timeout');
          this.clients.delete(clientId);
        }
      }

      // 清理空房间
      this.cleanupEmptyRooms();
    }, this.PING_INTERVAL);
  }

  /**
   * 清理空房间
   */
  private cleanupEmptyRooms(): void {
    for (const [roomId, room] of this.rooms) {
      if (room.isEmpty()) {
        this.rooms.delete(roomId);
        logger.debug({ roomId }, 'Empty room cleaned up');
      }
    }
  }

  // ===========================================
  // 公共 API
  // ===========================================

  /**
   * 发送消息给指定客户端
   */
  sendToClient(client: WebSocketClient, message: WebSocketMessage): boolean {
    if (client.socket.readyState !== WSWebSocket.OPEN) {
      // 加入消息队列
      this.queueMessage(client.id, message);
      return false;
    }

    try {
      client.socket.send(JSON.stringify(message));
      return true;
    } catch (error) {
      logger.error({ error, clientId: client.id }, 'Failed to send message to client');
      return false;
    }
  }

  /**
   * 发送消息给指定用户 (所有连接)
   */
  sendToUser(userId: string, message: WebSocketMessage): number {
    let sent = 0;
    for (const client of this.clients.values()) {
      if (client.userId === userId) {
        if (this.sendToClient(client, message)) {
          sent++;
        }
      }
    }
    return sent;
  }

  /**
   * 广播消息
   */
  broadcast(message: WebSocketMessage, options: BroadcastOptions = {}): number {
    let sent = 0;

    if (options.roomId) {
      // 广播到房间
      const room = this.rooms.get(options.roomId);
      if (room) {
        room.broadcast(message, options.excludeClientId, options.includeSelf);
        sent = room.clients.size;
      }
    } else {
      // 广播到所有客户端
      for (const [clientId, client] of this.clients) {
        if (options.excludeClientId === clientId && !options.includeSelf) continue;
        if (this.sendToClient(client, message)) {
          sent++;
        }
      }
    }

    return sent;
  }

  /**
   * 加入房间
   */
  joinRoom(client: WebSocketClient, roomId: string, options?: RoomOptions): boolean {
    let room = this.rooms.get(roomId);

    if (!room) {
      room = new Room(roomId, options);
      this.rooms.set(roomId, room);
    }

    const success = room.add(client);
    if (success) {
      logger.debug({ clientId: client.id, roomId }, 'Client joined room');
    }
    return success;
  }

  /**
   * 离开房间
   */
  leaveRoom(client: WebSocketClient, roomId: string): void {
    const room = this.rooms.get(roomId);
    if (room) {
      room.remove(client);
      logger.debug({ clientId: client.id, roomId }, 'Client left room');
    }
  }

  /**
   * 离开所有房间
   */
  leaveAllRooms(client: WebSocketClient): void {
    for (const roomId of client.roomIds) {
      const room = this.rooms.get(roomId);
      if (room) {
        room.remove(client);
      }
    }
    client.roomIds.clear();
    logger.debug({ clientId: client.id }, 'Client left all rooms');
  }

  /**
   * 获取房间列表
   */
  getRoomList(): string[] {
    return Array.from(this.rooms.keys());
  }

  /**
   * 获取房间信息
   */
  getRoomInfo(roomId: string) {
    const room = this.rooms.get(roomId);
    return room ? room.toJSON() : null;
  }

  /**
   * 获取所有房间信息
   */
  getRoomsInfo() {
    return Array.from(this.rooms.values()).map((room) => room.toJSON());
  }

  /**
   * 获取房间中的客户端
   */
  getRoomClients(roomId: string): string[] {
    const room = this.rooms.get(roomId);
    return room ? Array.from(room.clients.keys()) : [];
  }

  /**
   * 设置用户 ID
   */
  setUserId(clientId: string, userId: string): void {
    const client = this.clients.get(clientId);
    if (client) {
      client.userId = userId;
    }
  }

  /**
   * 设置客户端元数据
   */
  setMetadata(clientId: string, key: string, value: unknown): void {
    const client = this.clients.get(clientId);
    if (client) {
      client.metadata[key] = value;
    }
  }

  /**
   * 获取客户端信息
   */
  getClient(clientId: string): WebSocketClient | undefined {
    return this.clients.get(clientId);
  }

  /**
   * 获取所有在线客户端
   */
  getOnlineClients(): string[] {
    return Array.from(this.clients.keys());
  }

  /**
   * 获取在线用户数
   */
  getOnlineCount(): number {
    return this.clients.size;
  }

  /**
   * 获取用户连接数
   */
  getUserConnectionCount(userId: string): number {
    let count = 0;
    for (const client of this.clients.values()) {
      if (client.userId === userId) {
        count++;
      }
    }
    return count;
  }

  /**
   * 踢出用户
   */
  kickUser(userId: string, reason = 'Kicked by server'): void {
    for (const [clientId, client] of this.clients) {
      if (client.userId === userId) {
        this.sendToClient(client, { type: 'kicked', payload: { reason } });
        client.socket.close(4003, reason);
        this.handleDisconnect(client, reason);
        this.clients.delete(clientId);
      }
    }
  }

  /**
   * 踢出客户端
   */
  kickClient(clientId: string, reason = 'Kicked by server'): void {
    const client = this.clients.get(clientId);
    if (client) {
      this.sendToClient(client, { type: 'kicked', payload: { reason } });
      client.socket.close(4003, reason);
    }
  }

  // ===========================================
  // 消息队列
  // ===========================================

  /**
   * 队列消息
   */
  private queueMessage(clientId: string, message: WebSocketMessage): void {
    if (!this.messageQueue.has(clientId)) {
      this.messageQueue.set(clientId, []);
    }

    const queue = this.messageQueue.get(clientId)!;
    queue.push(message);

    // 限制队列大小
    if (queue.length > this.MAX_QUEUE_SIZE) {
      queue.shift();
    }
  }

  /**
   * 刷新消息队列
   */
  async flushQueue(clientId: string): Promise<void> {
    const queue = this.messageQueue.get(clientId);
    const client = this.clients.get(clientId);

    if (!queue || !client) return;

    for (const message of queue) {
      this.sendToClient(client, message);
    }

    this.messageQueue.delete(clientId);
  }

  /**
   * 清空消息队列
   */
  clearQueue(clientId: string): void {
    this.messageQueue.delete(clientId);
  }

  // ===========================================
  // 生命周期
  // ===========================================

  /**
   * 关闭 WebSocket 服务
   */
  async close(): Promise<void> {
    // 停止心跳
    if (this.pingInterval) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }

    // 关闭所有连接
    for (const client of this.clients.values()) {
      client.socket.close(1001, 'Server shutting down');
    }

    // 关闭服务器
    if (this.wss) {
      await new Promise<void>((resolve) => {
        this.wss!.close(() => {
          logger.info('WebSocket server closed');
          resolve();
        });
      });
      this.wss = null;
    }

    // 清空状态
    this.clients.clear();
    this.rooms.clear();
    this.messageQueue.clear();
  }

  /**
   * 获取服务状态
   */
  getStatus() {
    return {
      connected: this.wss !== null,
      clients: this.clients.size,
      rooms: this.rooms.size,
      uptime: this.wss ? process.uptime() : 0,
    };
  }
}

// ===========================================
// 导出单例
// ===========================================

export const wsService = new WebSocketService();

export default wsService;
