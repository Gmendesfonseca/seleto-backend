import { TestUser } from './auth-helper';

export const createUsersServiceMock = () => ({
  findById: jest.fn(),
  findAll: jest.fn(),
  activate: jest.fn(),
  requestEmailChange: jest.fn(),
  updateUsername: jest.fn(),
  update: jest.fn(),
  delete: jest.fn(),
});

type HttpMethod = 'get' | 'post' | 'put' | 'patch' | 'delete';

interface RequestFactory {
  createTestUser(overrides: { id: string }): TestUser;
  authenticatedRequest(method: HttpMethod, endpoint: string, user?: TestUser): { request: any };
}

// Every route of the users controller needs a token, and the /users/:id ones the token of that user.
export const signedRequest = (authHelper: RequestFactory, method: HttpMethod, endpoint: string) => {
  const user = authHelper.createTestUser({ id: endpoint.split('/')[2] });
  return authHelper.authenticatedRequest(method, endpoint, user).request;
};
