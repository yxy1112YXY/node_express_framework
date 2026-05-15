/**
 * 错误码枚举
 * 统一管理所有错误码，便于追踪和维护
 */

// ===========================================
// HTTP 通用错误 (1000-1999)
// ===========================================
export const HttpErrorCodes = {
  BAD_REQUEST: 'BAD_REQUEST',                    // 400
  UNAUTHORIZED: 'UNAUTHORIZED',                  // 401
  FORBIDDEN: 'FORBIDDEN',                        // 403
  NOT_FOUND: 'NOT_FOUND',                        // 404
  METHOD_NOT_ALLOWED: 'METHOD_NOT_ALLOWED',      // 405
  CONFLICT: 'CONFLICT',                          // 409
  GONE: 'GONE',                                  // 410
  UNPROCESSABLE_ENTITY: 'UNPROCESSABLE_ENTITY',  // 422
  TOO_MANY_REQUESTS: 'TOO_MANY_REQUESTS',        // 429
  INTERNAL_SERVER_ERROR: 'INTERNAL_SERVER_ERROR',// 500
  NOT_IMPLEMENTED: 'NOT_IMPLEMENTED',            // 501
  SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE',    // 503
} as const;

// ===========================================
// 认证错误 (2000-2999)
// ===========================================
export const AuthErrorCodes = {
  // Token 错误
  TOKEN_NOT_PROVIDED: 'TOKEN_NOT_PROVIDED',           // 401
  TOKEN_INVALID: 'TOKEN_INVALID',                       // 401
  TOKEN_EXPIRED: 'TOKEN_EXPIRED',                      // 401
  TOKEN_MALFORMED: 'TOKEN_MALFORMED',                  // 401
  TOKEN_BLACKLISTED: 'TOKEN_BLACKLISTED',             // 401
  
  // 凭证错误
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',           // 401
  CREDENTIALS_NOT_FOUND: 'CREDENTIALS_NOT_FOUND',      // 401
  
  // 账户状态
  ACCOUNT_LOCKED: 'ACCOUNT_LOCKED',                    // 423
  ACCOUNT_DISABLED: 'ACCOUNT_DISABLED',                // 403
  ACCOUNT_PENDING: 'ACCOUNT_PENDING',                  // 403
  EMAIL_NOT_VERIFIED: 'EMAIL_NOT_VERIFIED',           // 403
  
  // 刷新 Token
  REFRESH_TOKEN_EXPIRED: 'REFRESH_TOKEN_EXPIRED',      // 401
  REFRESH_TOKEN_INVALID: 'REFRESH_TOKEN_INVALID',      // 401
} as const;

// ===========================================
// 资源错误 (3000-3999)
// ===========================================
export const ResourceErrorCodes = {
  // 用户资源
  USER_NOT_FOUND: 'USER_NOT_FOUND',                   // 404
  USER_ALREADY_EXISTS: 'USER_ALREADY_EXISTS',         // 409
  USER_CANNOT_DELETE: 'USER_CANNOT_DELETE',           // 403
  EMAIL_ALREADY_EXISTS: 'EMAIL_ALREADY_EXISTS',       // 409
  USERNAME_ALREADY_EXISTS: 'USERNAME_ALREADY_EXISTS', // 409
  
  // 帖子资源
  POST_NOT_FOUND: 'POST_NOT_FOUND',                    // 404
  POST_ALREADY_EXISTS: 'POST_ALREADY_EXISTS',         // 409
  
  // 订单资源
  ORDER_NOT_FOUND: 'ORDER_NOT_FOUND',                  // 404
  
  // 产品资源
  PRODUCT_NOT_FOUND: 'PRODUCT_NOT_FOUND',              // 404
  PRODUCT_OUT_OF_STOCK: 'PRODUCT_OUT_OF_STOCK',        // 400
} as const;

// ===========================================
// 验证错误 (4000-4999)
// ===========================================
export const ValidationErrorCodes = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',                 // 422
  INVALID_INPUT: 'INVALID_INPUT',                       // 400
  MISSING_REQUIRED_FIELD: 'MISSING_REQUIRED_FIELD',    // 400
  INVALID_FORMAT: 'INVALID_FORMAT',                     // 400
  INVALID_LENGTH: 'INVALID_LENGTH',                     // 400
  INVALID_RANGE: 'INVALID_RANGE',                       // 400
  PASSWORD_TOO_WEAK: 'PASSWORD_TOO_WEAK',             // 422
} as const;

// ===========================================
// 业务逻辑错误 (5000-5999)
// ===========================================
export const BusinessErrorCodes = {
  INSUFFICIENT_PERMISSIONS: 'INSUFFICIENT_PERMISSIONS', // 403
  OPERATION_NOT_ALLOWED: 'OPERATION_NOT_ALLOWED',       // 403
  RESOURCE_CONFLICT: 'RESOURCE_CONFLICT',               // 409
  PAYMENT_FAILED: 'PAYMENT_FAILED',                     // 400
  PAYMENT_PENDING: 'PAYMENT_PENDING',                   // 400
  INSUFFICIENT_BALANCE: 'INSUFFICIENT_BALANCE',        // 400
} as const;

// ===========================================
// 数据库错误 (6000-6999)
// ===========================================
export const DatabaseErrorCodes = {
  DATABASE_CONNECTION_ERROR: 'DATABASE_CONNECTION_ERROR', // 503
  DATABASE_QUERY_ERROR: 'DATABASE_QUERY_ERROR',           // 500
  DUPLICATE_ENTRY: 'DUPLICATE_ENTRY',                    // 409
  FOREIGN_KEY_VIOLATION: 'FOREIGN_KEY_VIOLATION',        // 400
  RECORD_NOT_FOUND: 'RECORD_NOT_FOUND',                  // 404
} as const;

// ===========================================
// 完整错误码映射
// ===========================================
export const ErrorCodes = {
  ...HttpErrorCodes,
  ...AuthErrorCodes,
  ...ResourceErrorCodes,
  ...ValidationErrorCodes,
  ...BusinessErrorCodes,
  ...DatabaseErrorCodes,
} as const;

export type ErrorCode = typeof ErrorCodes[keyof typeof ErrorCodes];

/**
 * HTTP 状态码映射
 */
export const ErrorStatusMap: Record<ErrorCode, number> = {
  // HTTP
  [HttpErrorCodes.BAD_REQUEST]: 400,
  [HttpErrorCodes.UNAUTHORIZED]: 401,
  [HttpErrorCodes.FORBIDDEN]: 403,
  [HttpErrorCodes.NOT_FOUND]: 404,
  [HttpErrorCodes.METHOD_NOT_ALLOWED]: 405,
  [HttpErrorCodes.CONFLICT]: 409,
  [HttpErrorCodes.GONE]: 410,
  [HttpErrorCodes.UNPROCESSABLE_ENTITY]: 422,
  [HttpErrorCodes.TOO_MANY_REQUESTS]: 429,
  [HttpErrorCodes.INTERNAL_SERVER_ERROR]: 500,
  [HttpErrorCodes.NOT_IMPLEMENTED]: 501,
  [HttpErrorCodes.SERVICE_UNAVAILABLE]: 503,
  
  // Auth
  [AuthErrorCodes.TOKEN_NOT_PROVIDED]: 401,
  [AuthErrorCodes.TOKEN_INVALID]: 401,
  [AuthErrorCodes.TOKEN_EXPIRED]: 401,
  [AuthErrorCodes.TOKEN_MALFORMED]: 401,
  [AuthErrorCodes.TOKEN_BLACKLISTED]: 401,
  [AuthErrorCodes.INVALID_CREDENTIALS]: 401,
  [AuthErrorCodes.CREDENTIALS_NOT_FOUND]: 401,
  [AuthErrorCodes.ACCOUNT_LOCKED]: 423,
  [AuthErrorCodes.ACCOUNT_DISABLED]: 403,
  [AuthErrorCodes.ACCOUNT_PENDING]: 403,
  [AuthErrorCodes.EMAIL_NOT_VERIFIED]: 403,
  [AuthErrorCodes.REFRESH_TOKEN_EXPIRED]: 401,
  [AuthErrorCodes.REFRESH_TOKEN_INVALID]: 401,
  
  // Resource
  [ResourceErrorCodes.USER_NOT_FOUND]: 404,
  [ResourceErrorCodes.USER_ALREADY_EXISTS]: 409,
  [ResourceErrorCodes.USER_CANNOT_DELETE]: 403,
  [ResourceErrorCodes.EMAIL_ALREADY_EXISTS]: 409,
  [ResourceErrorCodes.USERNAME_ALREADY_EXISTS]: 409,
  [ResourceErrorCodes.POST_NOT_FOUND]: 404,
  [ResourceErrorCodes.POST_ALREADY_EXISTS]: 409,
  [ResourceErrorCodes.ORDER_NOT_FOUND]: 404,
  [ResourceErrorCodes.PRODUCT_NOT_FOUND]: 404,
  [ResourceErrorCodes.PRODUCT_OUT_OF_STOCK]: 400,
  
  // Validation
  [ValidationErrorCodes.VALIDATION_ERROR]: 422,
  [ValidationErrorCodes.INVALID_INPUT]: 400,
  [ValidationErrorCodes.MISSING_REQUIRED_FIELD]: 400,
  [ValidationErrorCodes.INVALID_FORMAT]: 400,
  [ValidationErrorCodes.INVALID_LENGTH]: 400,
  [ValidationErrorCodes.INVALID_RANGE]: 400,
  [ValidationErrorCodes.PASSWORD_TOO_WEAK]: 422,
  
  // Business
  [BusinessErrorCodes.INSUFFICIENT_PERMISSIONS]: 403,
  [BusinessErrorCodes.OPERATION_NOT_ALLOWED]: 403,
  [BusinessErrorCodes.RESOURCE_CONFLICT]: 409,
  [BusinessErrorCodes.PAYMENT_FAILED]: 400,
  [BusinessErrorCodes.PAYMENT_PENDING]: 400,
  [BusinessErrorCodes.INSUFFICIENT_BALANCE]: 400,
  
  // Database
  [DatabaseErrorCodes.DATABASE_CONNECTION_ERROR]: 503,
  [DatabaseErrorCodes.DATABASE_QUERY_ERROR]: 500,
  [DatabaseErrorCodes.DUPLICATE_ENTRY]: 409,
  [DatabaseErrorCodes.FOREIGN_KEY_VIOLATION]: 400,
  [DatabaseErrorCodes.RECORD_NOT_FOUND]: 404,
};
