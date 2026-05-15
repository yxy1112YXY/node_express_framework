/**
 * 国际化 (i18n) 模块
 * 支持多语言、复数形式、占位符替换、区域设置
 */

import fs from 'fs';
import path from 'path';
import { logger } from './utils/logger.js';

// ===========================================
// 类型定义
// ===========================================

export type Locale = 'en' | 'zh-CN' | 'zh-TW' | 'ja' | 'ko' | 'es' | 'fr' | 'de';

export interface LocaleConfig {
  locale: Locale;
  name: string;
  nativeName: string;
  dateFormat: string;
  timeFormat: string;
  numberFormat: {
    decimal: string;
    thousands: string;
    currency: string;
  };
}

export interface TranslateOptions {
  locale?: Locale;
  count?: number;
  replacements?: Record<string, string | number>;
}

export interface LocaleMessages {
  [key: string]: string | LocaleMessages;
}

export interface ValidationError {
  field: string;
  message: string;
  code: string;
}

// ===========================================
// 区域配置
// ===========================================

export const LOCALE_CONFIGS: Record<Locale, LocaleConfig> = {
  'en': {
    locale: 'en',
    name: 'English',
    nativeName: 'English',
    dateFormat: 'MM/DD/YYYY',
    timeFormat: 'HH:mm:ss',
    numberFormat: { decimal: '.', thousands: ',', currency: '$' },
  },
  'zh-CN': {
    locale: 'zh-CN',
    name: 'Chinese (Simplified)',
    nativeName: '简体中文',
    dateFormat: 'YYYY-MM-DD',
    timeFormat: 'HH:mm:ss',
    numberFormat: { decimal: '.', thousands: ',', currency: '¥' },
  },
  'zh-TW': {
    locale: 'zh-TW',
    name: 'Chinese (Traditional)',
    nativeName: '繁體中文',
    dateFormat: 'YYYY/MM/DD',
    timeFormat: 'HH:mm:ss',
    numberFormat: { decimal: '.', thousands: ',', currency: 'NT$' },
  },
  'ja': {
    locale: 'ja',
    name: 'Japanese',
    nativeName: '日本語',
    dateFormat: 'YYYY/MM/DD',
    timeFormat: 'HH:mm:ss',
    numberFormat: { decimal: '.', thousands: ',', currency: '¥' },
  },
  'ko': {
    locale: 'ko',
    name: 'Korean',
    nativeName: '한국어',
    dateFormat: 'YYYY.MM.DD',
    timeFormat: 'HH:mm:ss',
    numberFormat: { decimal: '.', thousands: ',', currency: '₩' },
  },
  'es': {
    locale: 'es',
    name: 'Spanish',
    nativeName: 'Español',
    dateFormat: 'DD/MM/YYYY',
    timeFormat: 'HH:mm:ss',
    numberFormat: { decimal: ',', thousands: '.', currency: '€' },
  },
  'fr': {
    locale: 'fr',
    name: 'French',
    nativeName: 'Français',
    dateFormat: 'DD/MM/YYYY',
    timeFormat: 'HH:mm:ss',
    numberFormat: { decimal: ',', thousands: ' ', currency: '€' },
  },
  'de': {
    locale: 'de',
    name: 'German',
    nativeName: 'Deutsch',
    dateFormat: 'DD.MM.YYYY',
    timeFormat: 'HH:mm:ss',
    numberFormat: { decimal: ',', thousands: '.', currency: '€' },
  },
};

// ===========================================
// 语言别名
// ===========================================

const LOCALE_ALIASES: Record<string, Locale> = {
  'zh': 'zh-CN',
  'zh-hans': 'zh-CN',
  'zh-hant': 'zh-TW',
  'cn': 'zh-CN',
  'tw': 'zh-TW',
  'jp': 'ja',
};

// ===========================================
// 默认语言
// ===========================================

const DEFAULT_LOCALE: Locale = 'en';
const FALLBACK_LOCALE: Locale = 'en';

// ===========================================
// 消息存储
// ===========================================

interface MessageStore {
  [locale: string]: LocaleMessages;
}

class I18nService {
  private messages: MessageStore = {};
  private currentLocale: Locale = DEFAULT_LOCALE;
  private supportedLocales: Set<Locale> = new Set();
  private initialized = false;

  /**
   * 初始化 i18n
   */
  initialize(localesDir?: string, defaultLocale?: Locale): void {
    if (this.initialized) {
      return;
    }

    // 设置默认语言
    if (defaultLocale && LOCALE_CONFIGS[defaultLocale]) {
      this.currentLocale = defaultLocale;
    }

    // 加载所有语言文件
    if (localesDir) {
      this.loadLocales(localesDir);
    }

    // 注册内置消息
    this.registerBuiltinMessages();

    this.initialized = true;
    logger.info({ 
      currentLocale: this.currentLocale, 
      supportedLocales: Array.from(this.supportedLocales) 
    }, 'i18n initialized');
  }

  /**
   * 加载语言文件
   */
  private loadLocales(localesDir: string): void {
    const fullPath = path.resolve(process.cwd(), localesDir);

    if (!fs.existsSync(fullPath)) {
      logger.warn({ localesDir: fullPath }, 'Locales directory not found');
      return;
    }

    const files = fs.readdirSync(fullPath);

    for (const file of files) {
      if (!file.endsWith('.json')) continue;

      const localeName = file.replace('.json', '') as Locale;
      const resolvedLocale = LOCALE_ALIASES[localeName] || localeName;

      if (!LOCALE_CONFIGS[resolvedLocale]) {
        logger.warn({ locale: localeName }, 'Unknown locale, skipping');
        continue;
      }

      try {
        const filePath = path.join(fullPath, file);
        const content = fs.readFileSync(filePath, 'utf-8');
        this.messages[resolvedLocale] = JSON.parse(content);
        this.supportedLocales.add(resolvedLocale);
        logger.debug({ locale: resolvedLocale }, 'Locale loaded');
      } catch (error) {
        logger.error({ error, file }, 'Failed to load locale file');
      }
    }
  }

  /**
   * 注册内置消息
   */
  private registerBuiltinMessages(): void {
    // 通用消息
    const commonMessages: LocaleMessages = {
      common: {
        ok: 'OK',
        cancel: 'Cancel',
        confirm: 'Confirm',
        save: 'Save',
        delete: 'Delete',
        edit: 'Edit',
        view: 'View',
        create: 'Create',
        update: 'Update',
        loading: 'Loading...',
        success: 'Success',
        error: 'Error',
        warning: 'Warning',
        info: 'Info',
        yes: 'Yes',
        no: 'No',
        required: 'Required',
        optional: 'Optional',
      },
      // 错误消息
      errors: {
        notFound: 'Not found',
        unauthorized: 'Unauthorized',
        forbidden: 'Forbidden',
        badRequest: 'Bad request',
        internalError: 'Internal server error',
        validationError: 'Validation error',
        networkError: 'Network error',
        timeoutError: 'Request timeout',
      },
      // 验证消息
      validation: {
        required: '{{field}} is required',
        minLength: '{{field}} must be at least {{min}} characters',
        maxLength: '{{field}} must be at most {{max}} characters',
        email: '{{field}} must be a valid email address',
        url: '{{field}} must be a valid URL',
        phone: '{{field}} must be a valid phone number',
        numeric: '{{field}} must be a number',
        integer: '{{field}} must be an integer',
        min: '{{field}} must be at least {{min}}',
        max: '{{field}} must be at most {{max}}',
        pattern: '{{field}} format is invalid',
        match: '{{field}} must match {{pattern}}',
        oneOf: '{{field}} must be one of: {{values}}',
        date: '{{field}} must be a valid date',
        datetime: '{{field}} must be a valid date and time',
      },
    };

    // 注册到每个支持的语言
    for (const locale of Object.keys(LOCALE_CONFIGS) as Locale[]) {
      this.messages[locale] = {
        ...commonMessages,
        ...this.messages[locale],
      };
      this.supportedLocales.add(locale);
    }
  }

  /**
   * 翻译
   */
  t(key: string, options?: TranslateOptions): string {
    const { locale, replacements, count } = options || {};
    const targetLocale = locale || this.currentLocale;

    let message = this.getMessage(key, targetLocale);

    if (message === key) {
      // 尝试使用备用语言
      message = this.getMessage(key, FALLBACK_LOCALE);
    }

    // 处理复数形式
    if (count !== undefined) {
      message = this.handlePlural(message, count, targetLocale);
    }

    // 替换占位符
    if (replacements) {
      message = this.replacePlaceholders(message, replacements);
    }

    return message;
  }

  /**
   * 获取翻译消息
   */
  private getMessage(key: string, locale: Locale): string {
    const messages = this.messages[locale];
    if (!messages) return key;

    const keys = key.split('.');
    let result: string | LocaleMessages = messages;

    for (const k of keys) {
      if (typeof result === 'object' && result !== null && k in result) {
        result = result[k];
      } else {
        return key;
      }
    }

    return typeof result === 'string' ? result : key;
  }

  /**
   * 处理复数形式
   */
  private handlePlural(message: string, count: number, locale: Locale): string {
    // 简单实现：检查消息是否包含 | 分隔的复数形式
    if (!message.includes('|')) return message;

    const parts = message.split('|').map((s) => s.trim());
    const pluralRules = this.getPluralRules(locale);

    let index: number;
    if (typeof pluralRules === 'function') {
      index = pluralRules(count);
    } else {
      index = count === 1 ? 0 : 1;
    }

    return parts[index] || parts[0] || message;
  }

  /**
   * 获取复数规则
   */
  private getPluralRules(locale: Locale): (n: number) => number {
    switch (locale) {
      case 'zh-CN':
      case 'zh-TW':
      case 'ja':
      case 'ko':
        // 这些语言没有复数形式
        return () => 0;
      case 'fr':
      case 'es':
        return (n) => (n > 1 ? 1 : 0);
      default:
        return (n) => (n === 1 ? 0 : 1);
    }
  }

  /**
   * 替换占位符
   */
  private replacePlaceholders(message: string, replacements: Record<string, string | number>): string {
    return message.replace(/\{\{(\w+)\}\}/g, (match, key) => {
      return key in replacements ? String(replacements[key]) : match;
    });
  }

  /**
   * 设置当前语言
   */
  setLocale(locale: Locale): void {
    const resolvedLocale = LOCALE_ALIASES[locale] || locale;

    if (!LOCALE_CONFIGS[resolvedLocale]) {
      logger.warn({ locale }, 'Unsupported locale, using default');
      this.currentLocale = DEFAULT_LOCALE;
      return;
    }

    this.currentLocale = resolvedLocale;
    logger.debug({ locale: this.currentLocale }, 'Locale changed');
  }

  /**
   * 获取当前语言
   */
  getLocale(): Locale {
    return this.currentLocale;
  }

  /**
   * 获取支持的语言列表
   */
  getSupportedLocales(): Locale[] {
    return Array.from(this.supportedLocales);
  }

  /**
   * 获取语言配置
   */
  getLocaleConfig(locale?: Locale): LocaleConfig {
    return LOCALE_CONFIGS[locale || this.currentLocale];
  }

  /**
   * 检测语言
   */
  detectLocale(acceptLanguage?: string, queryLocale?: string): Locale {
    // 1. 优先使用查询参数
    if (queryLocale) {
      const resolved = LOCALE_ALIASES[queryLocale] || queryLocale;
      if (this.supportedLocales.has(resolved as Locale)) {
        return resolved as Locale;
      }
    }

    // 2. 使用 Accept-Language header
    if (acceptLanguage) {
      const locale = this.parseAcceptLanguage(acceptLanguage);
      if (locale) {
        return locale;
      }
    }

    // 3. 使用默认语言
    return DEFAULT_LOCALE;
  }

  /**
   * 解析 Accept-Language header
   */
  private parseAcceptLanguage(header: string): Locale | null {
    const parts = header.split(',').map((s) => {
      const [locale, q] = s.trim().split(';q=');
      return {
        locale: locale.trim(),
        q: q ? parseFloat(q) : 1,
      };
    });

    parts.sort((a, b) => b.q - a.q);

    for (const { locale } of parts) {
      // 直接匹配
      const direct = LOCALE_ALIASES[locale] || locale;
      if (this.supportedLocales.has(direct as Locale)) {
        return direct as Locale;
      }

      // 语言部分匹配 (如 zh-CN 匹配 zh)
      const langPart = locale.split('-')[0];
      for (const supported of this.supportedLocales) {
        if (supported.startsWith(langPart)) {
          return supported;
        }
      }
    }

    return null;
  }

  /**
   * 格式化数字
   */
  formatNumber(num: number, locale?: Locale): string {
    const config = this.getLocaleConfig(locale);
    return new Intl.NumberFormat(locale || this.currentLocale).format(num);
  }

  /**
   * 格式化货币
   */
  formatCurrency(amount: number, currency: string, locale?: Locale): string {
    return new Intl.NumberFormat(locale || this.currentLocale, {
      style: 'currency',
      currency,
    }).format(amount);
  }

  /**
   * 格式化日期
   */
  formatDate(date: Date | string, locale?: Locale): string {
    return new Intl.DateTimeFormat(locale || this.currentLocale, {
      dateStyle: 'medium',
    }).format(new Date(date));
  }

  /**
   * 格式化时间
   */
  formatTime(date: Date | string, locale?: Locale): string {
    return new Intl.DateTimeFormat(locale || this.currentLocale, {
      timeStyle: 'short',
    }).format(new Date(date));
  }

  /**
   * 格式化日期时间
   */
  formatDateTime(date: Date | string, locale?: Locale): string {
    return new Intl.DateTimeFormat(locale || this.currentLocale, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(date));
  }

  /**
   * 相对时间格式化
   */
  formatRelativeTime(date: Date | string, locale?: Locale): string {
    const targetLocale = locale || this.currentLocale;
    const d = new Date(date);
    const now = new Date();
    const diff = now.getTime() - d.getTime();

    const rtf = new Intl.RelativeTimeFormat(targetLocale, { numeric: 'auto' });

    const seconds = Math.floor(diff / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);

    if (Math.abs(seconds) < 60) {
      return rtf.format(-seconds, 'second');
    } else if (Math.abs(minutes) < 60) {
      return rtf.format(-minutes, 'minute');
    } else if (Math.abs(hours) < 24) {
      return rtf.format(-hours, 'hour');
    } else {
      return rtf.format(-days, 'day');
    }
  }
}

// ===========================================
// 导出单例
// ===========================================

export const i18n = new I18nService();

// 便捷函数
export function t(key: string, options?: TranslateOptions): string {
  return i18n.t(key, options);
}

export function setLocale(locale: Locale): void {
  i18n.setLocale(locale);
}

export function getLocale(): Locale {
  return i18n.getLocale();
}

export function detectLocale(acceptLanguage?: string, queryLocale?: string): Locale {
  return i18n.detectLocale(acceptLanguage, queryLocale);
}

export function formatNumber(num: number, locale?: Locale): string {
  return i18n.formatNumber(num, locale);
}

export function formatCurrency(amount: number, currency: string, locale?: Locale): string {
  return i18n.formatCurrency(amount, currency, locale);
}

export function formatDate(date: Date | string, locale?: Locale): string {
  return i18n.formatDate(date, locale);
}

export function formatDateTime(date: Date | string, locale?: Locale): string {
  return i18n.formatDateTime(date, locale);
}

// ===========================================
// Express 中间件
// ===========================================

import { Request, Response, NextFunction } from 'express';

export function i18nMiddleware(req: Request, _res: Response, next: NextFunction): void {
  // 检测语言
  const acceptLanguage = req.headers['accept-language'];
  const queryLocale = req.query.locale as string | undefined;
  
  const locale = i18n.detectLocale(acceptLanguage, queryLocale);
  i18n.setLocale(locale);

  // 添加到请求对象
  req.i18n = {
    t: (key: string, options?: TranslateOptions) => i18n.t(key, { ...options, locale }),
    locale,
    setLocale: (l: Locale) => i18n.setLocale(l),
  };

  next();
}

// 扩展 Request 类型
declare global {
  namespace Express {
    interface Request {
      i18n?: {
        t: (key: string, options?: TranslateOptions) => string;
        locale: Locale;
        setLocale: (locale: Locale) => void;
      };
    }
  }
}

export default {
  i18n,
  t,
  setLocale,
  getLocale,
  detectLocale,
  formatNumber,
  formatCurrency,
  formatDate,
  formatDateTime,
  i18nMiddleware,
  LOCALE_CONFIGS,
};
