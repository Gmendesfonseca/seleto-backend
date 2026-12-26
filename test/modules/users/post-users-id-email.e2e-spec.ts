import { Test } from '@nestjs/testing';
import { ForbiddenException, INestApplication } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { faker } from '@faker-js/faker';
import { AuthHelper, expectUnauthorizedResponse } from '../../helpers/auth-helper';
import { UsersController } from '../../../src/domain/users/users.controller';
import { UsersServiceInterface } from '../../../src/domain/users/interfaces/user.service.interface';
import { authGuardProvider } from '../../helpers/auth-guard.provider';
import { createUsersServiceMock, signedRequest } from '../../helpers/e2e-users-mocks';
import { createValidationPipe } from '../../../src/infrastructure/config/validation-pipe';

describe('Users Controller - POST /users/:id/email (e2e)', () => {
  let app: INestApplication;
  let authHelper: AuthHelper;
  const service = createUsersServiceMock();

  const userId = faker.string.uuid();
  const body = { email: 'new@example.com', password: 'test-password' };
  const post = (payload: object, id = userId) =>
    signedRequest(authHelper, 'post', `/users/${id}/email`).send(payload);

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: 'test-secret', signOptions: { expiresIn: '1h' } })],
      controllers: [UsersController],
      providers: [authGuardProvider, { provide: UsersServiceInterface, useValue: service }],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(createValidationPipe());
    await app.init();
    authHelper = new AuthHelper(app);
  });

  afterAll(async () => {
    await app.close();
  });

  afterEach(() => {
    jest.resetAllMocks();
  });

  it('answers 401 without a token', async () => {
    const response = await authHelper
      .unauthenticatedRequest('post', `/users/${userId}/email`)
      .send(body);

    expectUnauthorizedResponse(response);
    expect(service.requestEmailChange).not.toHaveBeenCalled();
  });

  it('accepts the request of the account owner with an empty 204', async () => {
    const response = await post({ ...body, id: faker.string.uuid() });

    expect(response.status).toBe(204);
    expect(response.text).toBe('');
    expect(service.requestEmailChange).toHaveBeenCalledWith({ id: userId, ...body });
  });

  it.each([
    ['without an email', { password: 'test-password' }],
    ['without a password', { email: 'new@example.com' }],
    ['with an empty password', { email: 'new@example.com', password: '' }],
    ['with a malformed email', { email: 'nope', password: 'test-password' }],
    ['with an email too long to store', { ...body, email: `${'a.'.repeat(130)}@example.com` }],
  ])('answers 422 %s', async (_label, payload) => {
    expect((await post(payload)).status).toBe(422);
    expect(service.requestEmailChange).not.toHaveBeenCalled();
  });

  it('answers 400 for an id that is not a UUID', async () => {
    expect((await post(body, 'not-a-uuid')).status).toBe(400);
    expect(service.requestEmailChange).not.toHaveBeenCalled();
  });

  it('passes on the refusal of a wrong password', async () => {
    service.requestEmailChange.mockRejectedValue(new ForbiddenException('Invalid password'));

    const response = await post(body);

    expect(response.status).toBe(403);
    expect(response.body.message).toBe('Invalid password');
  });
});
