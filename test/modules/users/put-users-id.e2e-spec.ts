import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, NotFoundException, ValidationPipe } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { faker } from '@faker-js/faker';
import { AuthHelper, expectUnauthorizedResponse } from '../../helpers/auth-helper';
import { UsersController } from '../../../src/domain/users/users.controller';
import { UsersServiceInterface } from '../../../src/domain/users/interfaces/user.service.interface';
import { authGuardProvider } from '../../helpers/auth-guard.provider';
import { createUsersServiceMock } from '../../helpers/e2e-users-mocks';

describe('Users Controller - PUT /users/:id (e2e)', () => {
  let app: INestApplication;
  let authHelper: AuthHelper;
  let mockUsersService: any;

  const userId = faker.string.uuid();
  const validUpdateUserData = {
    username: faker.internet.username(),
    email: faker.internet.email(),
    status: 'ACTIVE',
    isVerified: true,
  };

  const mockUpdateResponse = {
    id: userId,
    ...validUpdateUserData,
    type: 'PERSON',
    createdAt: faker.date.past().toISOString(),
    updatedAt: faker.date.recent().toISOString(),
  };

  beforeAll(async () => {
    mockUsersService = createUsersServiceMock();

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [
        JwtModule.register({
          secret: 'test-secret',
          signOptions: { expiresIn: '1h' },
        }),
      ],
      controllers: [UsersController],
      providers: [
        authGuardProvider,
        {
          provide: UsersServiceInterface,
          useValue: mockUsersService,
        },
      ],
    }).compile();

    app = moduleFixture.createNestApplication();
    // Whitelisting, as the application does.
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true }));
    await app.init();

    authHelper = new AuthHelper(app);
  });

  afterAll(async () => {
    await app.close();
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('Authentication Tests', () => {
    it('should update user when authenticated', async () => {
      // Arrange
      mockUsersService.update.mockResolvedValue(mockUpdateResponse);
      const testUser = authHelper.createTestUser({ id: userId });

      // Act
      const { response } = await authHelper.authenticatedPut(
        `/users/${userId}`,
        validUpdateUserData,
        testUser,
      );

      // Assert
      expect(response.status).toBe(200);
      expect(response.body).toEqual(mockUpdateResponse);
      const { username, email } = validUpdateUserData;
      expect(mockUsersService.update).toHaveBeenCalledWith(userId, { username, email });
    });

    it('should return 401 when not authenticated', async () => {
      const response = await authHelper
        .unauthenticatedRequest('put', `/users/${userId}`)
        .send(validUpdateUserData);
      expectUnauthorizedResponse(response);
      expect(mockUsersService.update).not.toHaveBeenCalled();
    });

    it('should return 401 with invalid token', async () => {
      const response = await authHelper
        .invalidTokenRequest('put', `/users/${userId}`)
        .send(validUpdateUserData);
      expectUnauthorizedResponse(response);
      expect(mockUsersService.update).not.toHaveBeenCalled();
    });

    it('should return 401 with expired token', async () => {
      const response = await authHelper
        .expiredTokenRequest('put', `/users/${userId}`)
        .send(validUpdateUserData);
      expectUnauthorizedResponse(response);
      expect(mockUsersService.update).not.toHaveBeenCalled();
    });
  });

  describe('Validation Tests', () => {
    it('should validate UUID format for user ID', async () => {
      // Arrange
      const invalidId = 'not-a-uuid';
      const testUser = authHelper.createTestUser({ id: userId });

      // Act
      const { response } = await authHelper.authenticatedPut(
        `/users/${invalidId}`,
        validUpdateUserData,
        testUser,
      );

      // Assert
      expect(response.status).toBe(400);
      expect(mockUsersService.update).not.toHaveBeenCalled();
    });

    it('should validate email format when provided', async () => {
      // Arrange
      const invalidEmailData = {
        ...validUpdateUserData,
        email: 'invalid-email-format',
      };
      const testUser = authHelper.createTestUser({ id: userId });

      // Act
      const { response } = await authHelper.authenticatedPut(
        `/users/${userId}`,
        invalidEmailData,
        testUser,
      );

      // Assert
      expect(response.status).toBe(400);
      expect(mockUsersService.update).not.toHaveBeenCalled();
    });

    it('should validate username type when provided', async () => {
      // Arrange
      const invalidUsernameData = {
        ...validUpdateUserData,
        username: 12345,
      };
      const testUser = authHelper.createTestUser({ id: userId });

      // Act
      const { response } = await authHelper.authenticatedPut(
        `/users/${userId}`,
        invalidUsernameData,
        testUser,
      );

      // Assert
      expect(response.status).toBe(400);
      expect(mockUsersService.update).not.toHaveBeenCalled();
    });

    it('should not let status through to the service', async () => {
      // Arrange
      const invalidStatusData = {
        ...validUpdateUserData,
        status: 'INVALID_STATUS',
      };
      const testUser = authHelper.createTestUser({ id: userId });

      // Act
      const { response } = await authHelper.authenticatedPut(
        `/users/${userId}`,
        invalidStatusData,
        testUser,
      );

      // Assert
      expect(response.status).toBe(200);
      const [, forwarded] = mockUsersService.update.mock.calls[0];
      expect(Object.keys(forwarded).sort()).toEqual(['email', 'username']);
    });

    it('should accept partial updates', async () => {
      // Arrange
      const partialUpdateData = {
        username: faker.internet.username(),
      };
      mockUsersService.update.mockResolvedValue(mockUpdateResponse);
      const testUser = authHelper.createTestUser({ id: userId });

      // Act
      const { response } = await authHelper.authenticatedPut(
        `/users/${userId}`,
        partialUpdateData,
        testUser,
      );

      // Assert
      expect(response.status).toBe(200);
      expect(mockUsersService.update).toHaveBeenCalledWith(userId, partialUpdateData);
    });
  });

  describe('User Context Tests', () => {
    it('should work with person user', async () => {
      // Arrange
      mockUsersService.update.mockResolvedValue(mockUpdateResponse);
      const personUser = { ...authHelper.createPersonUser(), id: userId };

      // Act
      const { response } = await authHelper.authenticatedPut(
        `/users/${userId}`,
        validUpdateUserData,
        personUser,
      );

      // Assert
      expect(response.status).toBe(200);
      expect(mockUsersService.update).toHaveBeenCalled();
    });

    it('should work with company user', async () => {
      // Arrange
      mockUsersService.update.mockResolvedValue(mockUpdateResponse);
      const companyUser = { ...authHelper.createCompanyUser(), id: userId };

      // Act
      const { response } = await authHelper.authenticatedPut(
        `/users/${userId}`,
        validUpdateUserData,
        companyUser,
      );

      // Assert
      expect(response.status).toBe(200);
      expect(mockUsersService.update).toHaveBeenCalled();
    });
  });

  describe('Error Handling Tests', () => {
    it('should handle NotFoundException when user not found', async () => {
      // Arrange
      mockUsersService.update.mockRejectedValue(new NotFoundException('User not found'));
      const testUser = authHelper.createTestUser({ id: userId });

      // Act
      const { response } = await authHelper.authenticatedPut(
        `/users/${userId}`,
        validUpdateUserData,
        testUser,
      );

      // Assert
      expect(response.status).toBe(404);
    });

    it('should handle generic service errors as BadRequestException', async () => {
      // Arrange
      mockUsersService.update.mockRejectedValue(new Error('Database error'));
      const testUser = authHelper.createTestUser({ id: userId });

      // Act
      const { response } = await authHelper.authenticatedPut(
        `/users/${userId}`,
        validUpdateUserData,
        testUser,
      );

      // Assert
      expect(response.status).toBe(400);
      expect(response.body.message).toBe('Failed to update user');
    });

    it('should handle constraint violations', async () => {
      // Arrange
      const constraintError = new Error('Username already exists');
      constraintError.name = 'ConflictException';
      mockUsersService.update.mockRejectedValue(constraintError);
      const testUser = authHelper.createTestUser({ id: userId });

      // Act
      const { response } = await authHelper.authenticatedPut(
        `/users/${userId}`,
        validUpdateUserData,
        testUser,
      );

      // Assert
      expect(response.status).toBe(400);
    });
  });

  describe('Update Fields Tests', () => {
    it('should update username field', async () => {
      // Arrange
      const usernameUpdate = { username: faker.internet.username() };
      mockUsersService.update.mockResolvedValue({ ...mockUpdateResponse, ...usernameUpdate });
      const testUser = authHelper.createTestUser({ id: userId });

      // Act
      const { response } = await authHelper.authenticatedPut(
        `/users/${userId}`,
        usernameUpdate,
        testUser,
      );

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.username).toBe(usernameUpdate.username);
    });

    it('should update email field', async () => {
      // Arrange
      const emailUpdate = { email: faker.internet.email() };
      mockUsersService.update.mockResolvedValue({ ...mockUpdateResponse, ...emailUpdate });
      const testUser = authHelper.createTestUser({ id: userId });

      // Act
      const { response } = await authHelper.authenticatedPut(
        `/users/${userId}`,
        emailUpdate,
        testUser,
      );

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.email).toBe(emailUpdate.email);
    });

    it('should update status field', async () => {
      // Arrange
      const statusUpdate = { status: 'INACTIVE' };
      mockUsersService.update.mockResolvedValue({ ...mockUpdateResponse, ...statusUpdate });
      const testUser = authHelper.createTestUser({ id: userId });

      // Act
      const { response } = await authHelper.authenticatedPut(
        `/users/${userId}`,
        statusUpdate,
        testUser,
      );

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.status).toBe(statusUpdate.status);
    });

    it('should update isVerified field', async () => {
      // Arrange
      const verificationUpdate = { isVerified: false };
      mockUsersService.update.mockResolvedValue({
        ...mockUpdateResponse,
        ...verificationUpdate,
      });
      const testUser = authHelper.createTestUser({ id: userId });

      // Act
      const { response } = await authHelper.authenticatedPut(
        `/users/${userId}`,
        verificationUpdate,
        testUser,
      );

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.isVerified).toBe(verificationUpdate.isVerified);
    });

    it('should update multiple fields simultaneously', async () => {
      // Arrange
      const multipleFieldsUpdate = {
        username: faker.internet.username(),
        status: 'INACTIVE',
        isVerified: false,
      };
      mockUsersService.update.mockResolvedValue({
        ...mockUpdateResponse,
        ...multipleFieldsUpdate,
      });
      const testUser = authHelper.createTestUser({ id: userId });

      // Act
      const { response } = await authHelper.authenticatedPut(
        `/users/${userId}`,
        multipleFieldsUpdate,
        testUser,
      );

      // Assert
      expect(response.status).toBe(200);
      expect(response.body.username).toBe(multipleFieldsUpdate.username);
      expect(response.body.status).toBe(multipleFieldsUpdate.status);
      expect(response.body.isVerified).toBe(multipleFieldsUpdate.isVerified);
    });
  });

  describe('Response Structure Tests', () => {
    it('should return updated user data with correct structure', async () => {
      // Arrange
      mockUsersService.update.mockResolvedValue(mockUpdateResponse);
      const testUser = authHelper.createTestUser({ id: userId });

      // Act
      const { response } = await authHelper.authenticatedPut(
        `/users/${userId}`,
        validUpdateUserData,
        testUser,
      );

      // Assert
      expect(response.body).toMatchObject({
        id: expect.any(String),
        username: expect.any(String),
        email: expect.any(String),
        status: expect.any(String),
        type: expect.any(String),
        isVerified: expect.any(Boolean),
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      });
    });

    it('should not return sensitive data', async () => {
      // Arrange
      const userWithPassword = { ...mockUpdateResponse, password: 'secret123' };
      mockUsersService.update.mockResolvedValue(userWithPassword);
      const testUser = authHelper.createTestUser({ id: userId });

      // Act
      const { response } = await authHelper.authenticatedPut(
        `/users/${userId}`,
        validUpdateUserData,
        testUser,
      );

      // Assert
      expect(response.body).not.toHaveProperty('password');
    });
  });
});
