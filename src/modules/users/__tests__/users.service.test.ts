import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { UserService } from '../users.service';
import { UserRepository } from '../users.repository';
import { AppError } from '../../shared/core/errors/app-error';

// Mock 仓储
const mockRepository = {
  findByEmail: vi.fn(),
  findById: vi.fn(),
  findByUsername: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  verifyPassword: vi.fn(),
  hashPassword: vi.fn(),
  updatePassword: vi.fn(),
  softDelete: vi.fn(),
};

describe('UserService', () => {
  let service: UserService;

  beforeAll(() => {
    service = new UserService(mockRepository as any);
  });

  afterAll(() => {
    vi.clearAllMocks();
  });

  describe('register', () => {
    it('should register a new user successfully', async () => {
      const input = {
        email: 'test@example.com',
        username: 'testuser',
        password: 'Test1234',
        name: 'Test User',
      };

      mockRepository.findByEmail.mockResolvedValue(null);
      mockRepository.findByUsername.mockResolvedValue(null);
      mockRepository.hashPassword.mockResolvedValue('hashed_password');
      mockRepository.create.mockResolvedValue({
        id: 'user_123',
        email: input.email,
        username: input.username,
        name: input.name,
        status: 'ACTIVE',
        role: 'USER',
      });

      const result = await service.register(input);

      expect(result).toHaveProperty('accessToken');
      expect(result).toHaveProperty('refreshToken');
      expect(result.user.email).toBe(input.email);
      expect(mockRepository.create).toHaveBeenCalled();
    });

    it('should reject duplicate email', async () => {
      const input = {
        email: 'existing@example.com',
        username: 'newuser',
        password: 'Test1234',
      };

      mockRepository.findByEmail.mockResolvedValue({ id: 'existing' });

      await expect(service.register(input)).rejects.toThrow(AppError);
    });

    it('should reject duplicate username', async () => {
      const input = {
        email: 'new@example.com',
        username: 'existinguser',
        password: 'Test1234',
      };

      mockRepository.findByEmail.mockResolvedValue(null);
      mockRepository.findByUsername.mockResolvedValue({ id: 'existing' });

      await expect(service.register(input)).rejects.toThrow(AppError);
    });
  });

  describe('login', () => {
    it('should login with valid credentials', async () => {
      const user = {
        id: 'user_123',
        email: 'test@example.com',
        username: 'testuser',
        password: 'hashed_password',
        status: 'ACTIVE',
        role: 'USER',
        lockedUntil: null,
        loginAttempts: 0,
      };

      mockRepository.findByEmail.mockResolvedValue(user);
      mockRepository.verifyPassword.mockResolvedValue(true);
      mockRepository.updateLastLogin.mockResolvedValue(undefined);

      const result = await service.login({
        email: 'test@example.com',
        password: 'Test1234',
      });

      expect(result).toHaveProperty('accessToken');
      expect(result.user.email).toBe(user.email);
    });

    it('should reject invalid credentials', async () => {
      mockRepository.findByEmail.mockResolvedValue({
        id: 'user_123',
        status: 'ACTIVE',
        lockedUntil: null,
        loginAttempts: 0,
      });
      mockRepository.verifyPassword.mockResolvedValue(false);
      mockRepository.incrementLoginAttempts.mockResolvedValue({
        id: 'user_123',
        loginAttempts: 1,
      });

      await expect(
        service.login({
          email: 'test@example.com',
          password: 'wrongpassword',
        })
      ).rejects.toThrow(AppError);
    });
  });
});
