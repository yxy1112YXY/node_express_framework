import { AppError, ValidationError, NotFoundError } from '@/common/utils/app-error';

describe('AppError', () => {
  it('should create an error with correct properties', () => {
    const error = new AppError('Test error', 400, 'TEST_ERROR');

    expect(error.message).toBe('Test error');
    expect(error.statusCode).toBe(400);
    expect(error.code).toBe('TEST_ERROR');
    expect(error.isOperational).toBe(true);
  });

  it('should include details when provided', () => {
    const details = { field: 'email', reason: 'invalid format' };
    const error = new ValidationError('Validation failed', details);

    expect(error.details).toEqual(details);
  });

  it('should default to 500 status code', () => {
    const error = new AppError('Internal error');
    expect(error.statusCode).toBe(500);
  });
});

describe('NotFoundError', () => {
  it('should create a 404 error with resource name', () => {
    const error = new NotFoundError('User');

    expect(error.message).toBe('用户不存在');
    expect(error.statusCode).toBe(404);
    expect(error.code).toBe('NOT_FOUND');
  });
});

describe('ValidationError', () => {
  it('should create a 422 error with validation details', () => {
    const details = {
      email: 'Invalid email format',
      password: 'Password too short',
    };
    const error = new ValidationError('Validation failed', details);

    expect(error.statusCode).toBe(422);
    expect(error.code).toBe('VALIDATION_ERROR');
    expect(error.details).toEqual(details);
  });
});
