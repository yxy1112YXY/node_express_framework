/**
 * 文件上传模块 - 完整实现
 * 支持多种存储策略、本地/S3/OSS、云上传
 */

import multer, { FileFilterCallback, StorageEngine } from 'multer';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { config } from '../config/env.js';
import { logger } from './utils/logger.js';

// ===========================================
// 类型定义
// ===========================================

export interface UploadOptions {
  fieldName: string;
  maxSize?: number; // bytes
  allowedMimeTypes?: string[];
  allowedExtensions?: string[];
  customFilename?: (req: Express.Request, file: Express.Multer.File) => string;
}

export interface FileUploadResult {
  filename: string;
  originalName: string;
  mimetype: string;
  size: number;
  url: string;
  path: string;
  thumbnailUrl?: string;
}

export interface StorageStrategy {
  type: 'local' | 's3' | 'oss' | 'custom';
  basePath?: string;
  baseUrl?: string;
}

// ===========================================
// 目录管理
// ===========================================

const UPLOAD_DIRS = {
  avatar: 'uploads/avatars',
  image: 'uploads/images',
  document: 'uploads/documents',
  video: 'uploads/videos',
  audio: 'uploads/audio',
  temp: 'uploads/temp',
  attachment: 'uploads/attachments',
};

function ensureDir(dirPath: string): void {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
    logger.info({ dir: dirPath }, 'Created upload directory');
  }
}

// 确保所有上传目录存在
Object.values(UPLOAD_DIRS).forEach((dir) => ensureDir(dir));

// ===========================================
// 存储策略
// ===========================================

/**
 * 本地存储引擎
 */
export function createLocalStorage(destination?: string): StorageEngine {
  return multer.diskStorage({
    destination: (_req, _file, cb) => {
      const dest = destination || UPLOAD_DIRS.temp;
      ensureDir(dest);
      cb(null, dest);
    },
    filename: (_req, file, cb) => {
      const uniqueSuffix = `${Date.now()}-${crypto.randomBytes(16).toString('hex')}`;
      const ext = path.extname(file.originalname);
      cb(null, `${uniqueSuffix}${ext}`);
    },
  });
}

/**
 * 带日期分区的本地存储
 */
export function createDatePartitionedStorage(baseDir: string): StorageEngine {
  return multer.diskStorage({
    destination: (_req, _file, cb) => {
      const now = new Date();
      const year = now.getFullYear();
      const month = String(now.getMonth() + 1).padStart(2, '0');
      const day = String(now.getDate()).padStart(2, '0');
      const dest = path.join(baseDir, String(year), month, day);
      ensureDir(dest);
      cb(null, dest);
    },
    filename: (_req, file, cb) => {
      const uniqueSuffix = crypto.randomBytes(16).toString('hex');
      const ext = path.extname(file.originalname).toLowerCase();
      cb(null, `${uniqueSuffix}${ext}`);
    },
  });
}

/**
 * 自定义文件名存储
 */
export function createCustomFilenameStorage(
  baseDir: string,
  filenameGenerator: (req: Express.Request, file: Express.Multer.File) => string
): StorageEngine {
  return multer.diskStorage({
    destination: (_req, _file, cb) => {
      ensureDir(baseDir);
      cb(null, baseDir);
    },
    filename: (req, file, cb) => {
      const filename = filenameGenerator(req, file);
      const ext = path.extname(file.originalname).toLowerCase();
      cb(null, `${filename}${ext}`);
    },
  });
}

// ===========================================
// 文件过滤器
// ===========================================

/**
 * 图片过滤器
 */
export const imageFilter = (
  _req: Express.Request,
  file: Express.Multer.File,
  cb: FileFilterCallback
) => {
  const allowedMimeTypes = [
    'image/jpeg',
    'image/png',
    'image/gif',
    'image/webp',
    'image/svg+xml',
    'image/bmp',
    'image/tiff',
  ];

  if (allowedMimeTypes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error(`Only image files are allowed. Received: ${file.mimetype}`));
  }
};

/**
 * 文档过滤器
 */
export const documentFilter = (
  _req: Express.Request,
  file: Express.Multer.File,
  cb: FileFilterCallback
) => {
  const allowedMimeTypes = [
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'text/plain',
    'text/csv',
    'application/rtf',
  ];

  if (allowedMimeTypes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error(`Only document files are allowed. Received: ${file.mimetype}`));
  }
};

/**
 * 视频过滤器
 */
export const videoFilter = (
  _req: Express.Request,
  file: Express.Multer.File,
  cb: FileFilterCallback
) => {
  const allowedMimeTypes = [
    'video/mp4',
    'video/mpeg',
    'video/webm',
    'video/quicktime',
    'video/x-msvideo',
    'video/x-ms-wmv',
    'video/x-flv',
    'video/3gpp',
  ];

  if (allowedMimeTypes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error(`Only video files are allowed. Received: ${file.mimetype}`));
  }
};

/**
 * 音频过滤器
 */
export const audioFilter = (
  _req: Express.Request,
  file: Express.Multer.File,
  cb: FileFilterCallback
) => {
  const allowedMimeTypes = [
    'audio/mpeg',
    'audio/mp3',
    'audio/wav',
    'audio/ogg',
    'audio/flac',
    'audio/aac',
    'audio/m4a',
    'audio/x-m4a',
  ];

  if (allowedMimeTypes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error(`Only audio files are allowed. Received: ${file.mimetype}`));
  }
};

/**
 * 压缩包过滤器
 */
export const archiveFilter = (
  _req: Express.Request,
  file: Express.Multer.File,
  cb: FileFilterCallback
) => {
  const allowedMimeTypes = [
    'application/zip',
    'application/x-zip-compressed',
    'application/x-rar-compressed',
    'application/octet-stream',
    'application/x-7z-compressed',
    'application/gzip',
  ];

  const allowedExtensions = ['.zip', '.rar', '.7z', '.tar', '.gz', '.bz2'];

  const ext = path.extname(file.originalname).toLowerCase();
  if (allowedMimeTypes.includes(file.mimetype) || allowedExtensions.includes(ext)) {
    cb(null, true);
  } else {
    cb(new Error(`Only archive files are allowed. Received: ${file.mimetype}`));
  }
};

/**
 * 自定义过滤器
 */
export function createFileFilter(allowedMimeTypes: string[]) {
  return (
    _req: Express.Request,
    file: Express.Multer.File,
    cb: FileFilterCallback
  ) => {
    if (allowedMimeTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(
        new Error(
          `File type not allowed. Allowed types: ${allowedMimeTypes.join(', ')}`
        )
      );
    }
  };
}

// ===========================================
// 大小限制器
// ===========================================

export const FILE_SIZE_LIMITS = {
  avatar: 2 * 1024 * 1024, // 2MB
  image: 10 * 1024 * 1024, // 10MB
  document: 20 * 1024 * 1024, // 20MB
  video: 100 * 1024 * 1024, // 100MB
  audio: 30 * 1024 * 1024, // 30MB
  attachment: 50 * 1024 * 1024, // 50MB
};

// ===========================================
// 预设上传配置
// ===========================================

/**
 * 头像上传
 */
export const avatarUpload = multer({
  storage: createLocalStorage(UPLOAD_DIRS.avatar),
  limits: {
    fileSize: FILE_SIZE_LIMITS.avatar,
  },
  fileFilter: imageFilter,
});

/**
 * 通用图片上传
 */
export const imageUpload = multer({
  storage: createDatePartitionedStorage(UPLOAD_DIRS.image),
  limits: {
    fileSize: FILE_SIZE_LIMITS.image,
  },
  fileFilter: imageFilter,
});

/**
 * 文档上传
 */
export const documentUpload = multer({
  storage: createDatePartitionedStorage(UPLOAD_DIRS.document),
  limits: {
    fileSize: FILE_SIZE_LIMITS.document,
  },
  fileFilter: documentFilter,
});

/**
 * 视频上传
 */
export const videoUpload = multer({
  storage: createDatePartitionedStorage(UPLOAD_DIRS.video),
  limits: {
    fileSize: FILE_SIZE_LIMITS.video,
  },
  fileFilter: videoFilter,
});

/**
 * 音频上传
 */
export const audioUpload = multer({
  storage: createDatePartitionedStorage(UPLOAD_DIRS.audio),
  limits: {
    fileSize: FILE_SIZE_LIMITS.audio,
  },
  fileFilter: audioFilter,
});

/**
 * 附件上传
 */
export const attachmentUpload = multer({
  storage: createDatePartitionedStorage(UPLOAD_DIRS.attachment),
  limits: {
    fileSize: FILE_SIZE_LIMITS.attachment,
  },
  fileFilter: (req, file, cb) => {
    // 允许所有类型的文件
    cb(null, true);
  },
});

/**
 * 临时文件上传 (自动清理)
 */
export const tempUpload = multer({
  storage: createLocalStorage(UPLOAD_DIRS.temp),
  limits: {
    fileSize: FILE_SIZE_LIMITS.document,
  },
});

// ===========================================
// 多文件上传工厂
// ===========================================

export function createMultiUpload(options: {
  fieldname: string;
  maxCount: number;
  type: 'image' | 'document' | 'video' | 'audio' | 'attachment';
}) {
  const { fieldname, maxCount, type } = options;

  let upload;
  switch (type) {
    case 'image':
      upload = imageUpload;
      break;
    case 'document':
      upload = documentUpload;
      break;
    case 'video':
      upload = videoUpload;
      break;
    case 'audio':
      upload = audioUpload;
      break;
    default:
      upload = attachmentUpload;
  }

  return upload.array(fieldname, maxCount);
}

// ===========================================
// 文件处理工具
// ===========================================

/**
 * 生成唯一文件名
 */
export function generateUniqueFilename(
  originalName: string,
  prefix?: string
): string {
  const ext = path.extname(originalName).toLowerCase();
  const timestamp = Date.now();
  const random = crypto.randomBytes(8).toString('hex');
  return prefix ? `${prefix}_${timestamp}_${random}${ext}` : `${timestamp}_${random}${ext}`;
}

/**
 * 获取文件扩展名
 */
export function getFileExtension(filename: string): string {
  return path.extname(filename).toLowerCase().replace('.', '');
}

/**
 * 获取文件 MIME 类型
 */
export function getMimeType(extension: string): string {
  const mimeTypes: Record<string, string> = {
    // Images
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    gif: 'image/gif',
    webp: 'image/webp',
    svg: 'image/svg+xml',
    bmp: 'image/bmp',
    tiff: 'image/tiff',
    // Documents
    pdf: 'application/pdf',
    doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xls: 'application/vnd.ms-excel',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ppt: 'application/vnd.ms-powerpoint',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    txt: 'text/plain',
    csv: 'text/csv',
    // Videos
    mp4: 'video/mp4',
    mpeg: 'video/mpeg',
    webm: 'video/webm',
    mov: 'video/quicktime',
    avi: 'video/x-msvideo',
    // Audio
    mp3: 'audio/mpeg',
    wav: 'audio/wav',
    ogg: 'audio/ogg',
    flac: 'audio/flac',
    m4a: 'audio/m4a',
    // Archives
    zip: 'application/zip',
    rar: 'application/x-rar-compressed',
    '7z': 'application/x-7z-compressed',
    tar: 'application/x-tar',
    gz: 'application/gzip',
  };

  return mimeTypes[extension.toLowerCase().replace('.', '')] || 'application/octet-stream';
}

/**
 * 判断是否为图片
 */
export function isImage(mimetype: string): boolean {
  return mimetype.startsWith('image/');
}

/**
 * 判断是否为视频
 */
export function isVideo(mimetype: string): boolean {
  return mimetype.startsWith('video/');
}

/**
 * 判断是否为音频
 */
export function isAudio(mimetype: string): boolean {
  return mimetype.startsWith('audio/');
}

/**
 * 获取文件大小描述
 */
export function formatFileSize(bytes: number): string {
  if (bytes === 0) return '0 B';

  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const k = 1024;
  const i = Math.floor(Math.log(bytes) / Math.log(k));

  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${units[i]}`;
}

/**
 * 安全化文件名
 */
export function sanitizeFilename(filename: string): string {
  // 移除不安全字符
  return filename
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_{2,}/g, '_')
    .substring(0, 255);
}

// ===========================================
// 文件操作
// ===========================================

/**
 * 删除文件
 */
export async function deleteFile(filePath: string): Promise<void> {
  try {
    if (fs.existsSync(filePath)) {
      await fs.promises.unlink(filePath);
      logger.debug({ filePath }, 'File deleted');
    }
  } catch (error) {
    logger.error({ error, filePath }, 'Failed to delete file');
    throw error;
  }
}

/**
 * 复制文件
 */
export async function copyFile(
  source: string,
  destination: string
): Promise<void> {
  try {
    const destDir = path.dirname(destination);
    ensureDir(destDir);
    await fs.promises.copyFile(source, destination);
    logger.debug({ source, destination }, 'File copied');
  } catch (error) {
    logger.error({ error, source, destination }, 'Failed to copy file');
    throw error;
  }
}

/**
 * 移动文件
 */
export async function moveFile(
  source: string,
  destination: string
): Promise<void> {
  try {
    const destDir = path.dirname(destination);
    ensureDir(destDir);
    await fs.promises.rename(source, destination);
    logger.debug({ source, destination }, 'File moved');
  } catch (error) {
    // 如果跨设备移动失败，先复制再删除
    await copyFile(source, destination);
    await deleteFile(source);
    logger.debug({ source, destination }, 'File moved (copy + delete)');
  }
}

/**
 * 获取文件信息
 */
export async function getFileInfo(
  filePath: string
): Promise<{
  size: number;
  created: Date;
  modified: Date;
  isFile: boolean;
}> {
  const stats = await fs.promises.stat(filePath);
  return {
    size: stats.size,
    created: stats.birthtime,
    modified: stats.mtime,
    isFile: stats.isFile(),
  };
}

/**
 * 清理临时文件 (超过指定时间的)
 */
export async function cleanupTempFiles(maxAgeMs = 24 * 60 * 60 * 1000): Promise<number> {
  try {
    const files = await fs.promises.readdir(UPLOAD_DIRS.temp);
    const now = Date.now();
    let deleted = 0;

    for (const file of files) {
      const filePath = path.join(UPLOAD_DIRS.temp, file);
      const stats = await fs.promises.stat(filePath);

      if (now - stats.mtime.getTime() > maxAgeMs) {
        await fs.promises.unlink(filePath);
        deleted++;
      }
    }

    if (deleted > 0) {
      logger.info({ deleted }, 'Temp files cleaned up');
    }

    return deleted;
  } catch (error) {
    logger.error({ error }, 'Failed to cleanup temp files');
    return 0;
  }
}

// ===========================================
// 云存储接口 (预留)
// ===========================================

export interface CloudStorage {
  upload(file: Express.Multer.File): Promise<string>;
  delete(key: string): Promise<void>;
  getUrl(key: string): string;
}

/**
 * S3 存储适配器 (预留实现)
 */
export class S3Storage implements CloudStorage {
  async upload(file: Express.Multer.File): Promise<string> {
    // TODO: 实现 S3 上传
    throw new Error('S3 storage not implemented');
  }

  async delete(key: string): Promise<void> {
    // TODO: 实现 S3 删除
    throw new Error('S3 storage not implemented');
  }

  getUrl(key: string): string {
    // TODO: 返回 S3 URL
    return key;
  }
}

/**
 * OSS 存储适配器 (预留实现)
 */
export class OSSStorage implements CloudStorage {
  async upload(file: Express.Multer.File): Promise<string> {
    // TODO: 实现 OSS 上传
    throw new Error('OSS storage not implemented');
  }

  async delete(key: string): Promise<void> {
    // TODO: 实现 OSS 删除
    throw new Error('OSS storage not implemented');
  }

  getUrl(key: string): string {
    // TODO: 返回 OSS URL
    return key;
  }
}

// ===========================================
// 文件验证结果
// ===========================================

export interface FileValidationResult {
  valid: boolean;
  error?: string;
  file?: Express.Multer.File;
}

/**
 * 验证上传文件
 */
export function validateFile(
  file: Express.Multer.File,
  options: {
    allowedMimeTypes?: string[];
    maxSize?: number;
    required?: boolean;
  }
): FileValidationResult {
  const { allowedMimeTypes, maxSize, required = true } = options;

  if (!file) {
    return {
      valid: !required,
      error: required ? 'No file uploaded' : undefined,
    };
  }

  if (allowedMimeTypes && !allowedMimeTypes.includes(file.mimetype)) {
    return {
      valid: false,
      error: `Invalid file type. Allowed: ${allowedMimeTypes.join(', ')}`,
    };
  }

  if (maxSize && file.size > maxSize) {
    return {
      valid: false,
      error: `File too large. Max size: ${formatFileSize(maxSize)}`,
    };
  }

  return { valid: true, file };
}

// ===========================================
// 导出上传配置
// ===========================================

export const uploadConfigs = {
  avatar: {
    upload: avatarUpload,
    limits: FILE_SIZE_LIMITS.avatar,
    filter: imageFilter,
    directory: UPLOAD_DIRS.avatar,
  },
  image: {
    upload: imageUpload,
    limits: FILE_SIZE_LIMITS.image,
    filter: imageFilter,
    directory: UPLOAD_DIRS.image,
  },
  document: {
    upload: documentUpload,
    limits: FILE_SIZE_LIMITS.document,
    filter: documentFilter,
    directory: UPLOAD_DIRS.document,
  },
  video: {
    upload: videoUpload,
    limits: FILE_SIZE_LIMITS.video,
    filter: videoFilter,
    directory: UPLOAD_DIRS.video,
  },
  audio: {
    upload: audioUpload,
    limits: FILE_SIZE_LIMITS.audio,
    filter: audioFilter,
    directory: UPLOAD_DIRS.audio,
  },
  attachment: {
    upload: attachmentUpload,
    limits: FILE_SIZE_LIMITS.attachment,
    filter: archiveFilter,
    directory: UPLOAD_DIRS.attachment,
  },
};

export default {
  upload: {
    avatar: avatarUpload,
    image: imageUpload,
    document: documentUpload,
    video: videoUpload,
    audio: audioUpload,
    attachment: attachmentUpload,
    temp: tempUpload,
  },
  filter: {
    image: imageFilter,
    document: documentFilter,
    video: videoFilter,
    audio: audioFilter,
    archive: archiveFilter,
  },
  limits: FILE_SIZE_LIMITS,
  utils: {
    generateUniqueFilename,
    getFileExtension,
    getMimeType,
    isImage,
    isVideo,
    isAudio,
    formatFileSize,
    sanitizeFilename,
    deleteFile,
    copyFile,
    moveFile,
    getFileInfo,
    cleanupTempFiles,
    validateFile,
  },
};
