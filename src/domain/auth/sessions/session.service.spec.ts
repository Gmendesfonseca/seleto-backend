import { Sequelize } from 'sequelize-typescript';
import { RefreshTokenRepository } from '../repositories/refresh-token.repository.interface';
import { ROTATION_GRACE_MS, SessionService } from './session.service';
import { hashToken } from './token-hash';

describe('SessionService', () => {
  const repository = {
    lockUser: jest.fn(),
    create: jest.fn(),
    findByHash: jest.fn(),
    markRotated: jest.fn(),
    revokeSession: jest.fn(),
    revokeUser: jest.fn(),
    deleteExpired: jest.fn(),
  };
  const tx = {};
  const sequelize = { transaction: (work: (t: unknown) => unknown) => work(tx) };
  const next = { token: 'next-token', sessionId: 'ignored', expiresAt: new Date('2030-01-01') };
  const row = { id: 't-1', user_id: 'user-1', sessionId: 's-1', rotatedAt: null, revokedAt: null };
  let service: SessionService;

  beforeEach(() => {
    jest.resetAllMocks();
    repository.lockUser.mockResolvedValue('password-hash');
    repository.deleteExpired.mockResolvedValue(undefined);
    service = new SessionService(
      repository as unknown as RefreshTokenRepository,
      sequelize as unknown as Sequelize,
    );
  });

  const rotate = () => service.rotate('user-1', 'old-token', next);

  it('looks the presented token up by its hash and rotates it within its session', async () => {
    repository.findByHash.mockResolvedValue(row);

    await expect(rotate()).resolves.toBe(true);

    expect(repository.findByHash).toHaveBeenCalledWith(hashToken('old-token'), tx);
    expect(repository.markRotated).toHaveBeenCalledWith('t-1', expect.any(Date), tx);
    expect(repository.create.mock.calls[0][0]).toMatchObject({
      sessionId: 's-1',
      tokenHash: hashToken('next-token'),
    });
  });

  it('honours a token rotated inside the grace window', async () => {
    repository.findByHash.mockResolvedValue({ ...row, rotatedAt: new Date() });

    await expect(rotate()).resolves.toBe(true);

    expect(repository.revokeSession).not.toHaveBeenCalled();
  });

  it('revokes the session when a token comes back after the grace window', async () => {
    const rotatedAt = new Date(Date.now() - ROTATION_GRACE_MS - 1000);
    repository.findByHash.mockResolvedValue({ ...row, rotatedAt });

    await expect(rotate()).resolves.toBe(false);

    expect(repository.revokeSession).toHaveBeenCalledWith('user-1', 's-1', expect.any(Date), tx);
    expect(repository.create).not.toHaveBeenCalled();
  });

  it.each([
    ['unknown', null],
    ['revoked', { ...row, revokedAt: new Date() }],
    ["another user's", { ...row, user_id: 'user-2' }],
  ])('refuses an %s token', async (_label, found) => {
    repository.findByHash.mockResolvedValue(found);

    await expect(rotate()).resolves.toBe(false);

    expect(repository.create).not.toHaveBeenCalled();
  });

  it('opens no session when the password changed after it was checked', async () => {
    await expect(service.open('user-1', 'stale-hash', next)).resolves.toBe(false);

    expect(repository.create).not.toHaveBeenCalled();
  });
});
