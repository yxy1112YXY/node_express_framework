/**
 * 邮件服务
 * 支持 SMTP 配置和模板邮件
 */

import nodemailer, { Transporter, SendMailOptions } from 'nodemailer';
import { config } from '../../config/env.js';
import { logger } from './logger.js';
import { format } from './helpers.js';

// ===========================================
// 类型定义
// ===========================================

export interface EmailOptions {
  to: string | string[];
  subject: string;
  html?: string;
  text?: string;
  cc?: string | string[];
  bcc?: string | string[];
  attachments?: Array<{
    filename: string;
    content?: Buffer | string;
    path?: string;
    href?: string;
  }>;
}

export interface EmailTemplate {
  name: string;
  subject: string;
  template: string;
}

interface TemplateData {
  [key: string]: string | number | boolean | undefined;
}

// ===========================================
// 邮件客户端
// ===========================================

class EmailClient {
  private transporter: Transporter | null = null;
  private templates: Map<string, EmailTemplate> = new Map();
  private initialized = false;

  /**
   * 初始化邮件客户端
   */
  async initialize(): Promise<void> {
    if (this.initialized) return;

    // 创建 SMTP 传输器
    this.transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST || 'smtp.example.com',
      port: parseInt(process.env.SMTP_PORT || '587', 10),
      secure: process.env.SMTP_SECURE === 'true',
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
    });

    // 验证连接
    try {
      await this.transporter.verify();
      logger.info('Email client initialized');
      this.initialized = true;
    } catch (error) {
      logger.warn({ error }, 'Email client initialization failed, emails will be logged only');
    }
  }

  /**
   * 注册邮件模板
   */
  registerTemplate(template: EmailTemplate): void {
    this.templates.set(template.name, template);
  }

  /**
   * 加载 HTML 模板
   */
  private loadTemplate(name: string, data: TemplateData): string {
    const template = this.templates.get(name);
    if (!template) {
      logger.warn({ name }, 'Template not found');
      return '';
    }

    let html = template.template;
    
    // 替换模板变量 {{variable}}
    Object.entries(data).forEach(([key, value]) => {
      if (value !== undefined) {
        html = html.replace(new RegExp(`{{${key}}}`, 'g'), String(value));
      }
    });

    return html;
  }

  /**
   * 发送邮件
   */
  async send(options: EmailOptions): Promise<boolean> {
    await this.initialize();

    const mailOptions: SendMailOptions = {
      from: {
        name: process.env.SMTP_FROM_NAME || 'Express Enterprise',
        address: process.env.SMTP_FROM_EMAIL || 'noreply@example.com',
      },
      to: Array.isArray(options.to) ? options.to.join(', ') : options.to,
      subject: options.subject,
      html: options.html,
      text: options.text,
      cc: options.cc ? (Array.isArray(options.cc) ? options.cc.join(', ') : options.cc) : undefined,
      bcc: options.bcc ? (Array.isArray(options.bcc) ? options.bcc.join(', ') : options.bcc) : undefined,
      attachments: options.attachments,
    };

    // 开发环境记录邮件
    if (config.app.isDev || !this.transporter) {
      logger.info({ mailOptions }, 'Email (dev mode):');
      logger.info({ to: mailOptions.to, subject: mailOptions.subject });
      return true;
    }

    try {
      const result = await this.transporter!.sendMail(mailOptions);
      logger.info({ messageId: result.messageId }, 'Email sent');
      return true;
    } catch (error) {
      logger.error({ error, to: mailOptions.to, subject: mailOptions.subject }, 'Failed to send email');
      return false;
    }
  }

  /**
   * 使用模板发送邮件
   */
  async sendWithTemplate(
    templateName: string,
    to: string | string[],
    data: TemplateData
  ): Promise<boolean> {
    const template = this.templates.get(templateName);
    if (!template) {
      logger.error({ templateName }, 'Template not found');
      return false;
    }

    const html = this.loadTemplate(templateName, data);

    return this.send({
      to,
      subject: template.subject,
      html,
    });
  }
}

// ===========================================
// 邮件服务实例
// ===========================================

export const emailService = new EmailClient();

// ===========================================
// 内置邮件模板
// ===========================================

emailService.registerTemplate({
  name: 'welcome',
  subject: '欢迎注册 {{appName}}',
  template: `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
    .container { max-width: 600px; margin: 0 auto; padding: 20px; }
    .header { background: #4A90D9; color: white; padding: 20px; text-align: center; }
    .content { padding: 20px; background: #f9f9f9; }
    .button { display: inline-block; padding: 12px 24px; background: #4A90D9; color: white; text-decoration: none; border-radius: 4px; }
    .footer { padding: 20px; text-align: center; color: #666; font-size: 12px; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1>欢迎 {{username}}!</h1>
    </div>
    <div class="content">
      <p>感谢您注册 {{appName}}！</p>
      <p>您的账号信息：</p>
      <ul>
        <li>邮箱：{{email}}</li>
        <li>注册时间：{{registerTime}}</li>
      </ul>
      <p style="text-align: center; margin-top: 20px;">
        <a href="{{verifyUrl}}" class="button">验证邮箱</a>
      </p>
    </div>
    <div class="footer">
      <p>此邮件由系统自动发送，请勿回复。</p>
      <p>&copy; {{year}} {{appName}}. All rights reserved.</p>
    </div>
  </div>
</body>
</html>
  `,
});

emailService.registerTemplate({
  name: 'password-reset',
  subject: '{{appName}} 密码重置',
  template: `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
    .container { max-width: 600px; margin: 0 auto; padding: 20px; }
    .header { background: #e74c3c; color: white; padding: 20px; text-align: center; }
    .content { padding: 20px; background: #f9f9f9; }
    .code { font-size: 24px; font-weight: bold; text-align: center; padding: 20px; background: #fff; border: 2px dashed #e74c3c; margin: 20px 0; }
    .button { display: inline-block; padding: 12px 24px; background: #e74c3c; color: white; text-decoration: none; border-radius: 4px; }
    .footer { padding: 20px; text-align: center; color: #666; font-size: 12px; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1>密码重置请求</h1>
    </div>
    <div class="content">
      <p>您好 {{username}},</p>
      <p>我们收到了您的密码重置请求。如果不是您本人操作，请忽略此邮件。</p>
      <p>您的验证码：</p>
      <div class="code">{{resetCode}}</div>
      <p>或者点击下面的链接重置密码：</p>
      <p style="text-align: center;">
        <a href="{{resetUrl}}" class="button">重置密码</a>
      </p>
      <p>此链接将在 {{expiresIn}} 后过期。</p>
    </div>
    <div class="footer">
      <p>此邮件由系统自动发送，请勿回复。</p>
      <p>如果您没有请求密码重置，请忽略此邮件。</p>
    </div>
  </div>
</body>
</html>
  `,
});

emailService.registerTemplate({
  name: 'email-verification',
  subject: '{{appName}} 邮箱验证',
  template: `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
    .container { max-width: 600px; margin: 0 auto; padding: 20px; }
    .header { background: #27ae60; color: white; padding: 20px; text-align: center; }
    .content { padding: 20px; background: #f9f9f9; }
    .button { display: inline-block; padding: 12px 24px; background: #27ae60; color: white; text-decoration: none; border-radius: 4px; }
    .footer { padding: 20px; text-align: center; color: #666; font-size: 12px; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1>验证您的邮箱</h1>
    </div>
    <div class="content">
      <p>您好 {{username}},</p>
      <p>感谢注册 {{appName}}！请点击下面的按钮验证您的邮箱地址。</p>
      <p style="text-align: center; margin-top: 20px;">
        <a href="{{verifyUrl}}" class="button">验证邮箱</a>
      </p>
      <p>或者复制以下链接到浏览器打开：</p>
      <p style="word-break: break-all; color: #666;">{{verifyUrl}}</p>
      <p>此链接将在 24 小时后过期。</p>
    </div>
    <div class="footer">
      <p>此邮件由系统自动发送，请勿回复。</p>
    </div>
  </div>
</body>
</html>
  `,
});

// ===========================================
// 便捷发送函数
// ===========================================

/**
 * 发送欢迎邮件
 */
export async function sendWelcomeEmail(
  to: string,
  username: string,
  email: string,
  verifyUrl?: string
): Promise<boolean> {
  return emailService.sendWithTemplate('welcome', to, {
    appName: config.app.name,
    username,
    email,
    registerTime: format(new Date(), 'YYYY-MM-DD HH:mm:ss'),
    verifyUrl: verifyUrl || `${config.app.apiPrefix}/auth/verify`,
    year: new Date().getFullYear(),
  });
}

/**
 * 发送密码重置邮件
 */
export async function sendPasswordResetEmail(
  to: string,
  username: string,
  resetCode: string,
  resetUrl: string,
  expiresIn: string = '1小时'
): Promise<boolean> {
  return emailService.sendWithTemplate('password-reset', to, {
    appName: config.app.name,
    username,
    resetCode,
    resetUrl,
    expiresIn,
  });
}

/**
 * 发送邮箱验证邮件
 */
export async function sendEmailVerification(
  to: string,
  username: string,
  verifyUrl: string
): Promise<boolean> {
  return emailService.sendWithTemplate('email-verification', to, {
    appName: config.app.name,
    username,
    verifyUrl,
  });
}
