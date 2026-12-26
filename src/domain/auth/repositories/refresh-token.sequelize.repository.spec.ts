import { RefreshTokenSequelizeRepository } from './refresh-token.sequelize.repository';
import { RefreshToken } from '../models/refresh-token.model';
import { User } from '../../users/user.model';

describe('RefreshTokenSequelizeRepository', () => {
  const model = { create: jest.fn(), update: jest.fn(), destroy: jest.fn() };
  const users = { findOne: jest.fn() };
  const tx = { LOCK: { UPDATE: 'UPDATE' } } as never;
  const at = new Date('2030-01-01T00:00:00Z');
  let repository: RefreshTokenSequelizeRepository;

  beforeEach(() => {
    jest.clearAllMocks();
    repository = new RefreshTokenSequelizeRepository(
      model as unknown as typeof RefreshToken,
      users as unknown as typeof User,
    );
  });

  it('persists the owner in the user_id column and never a plain token', async () => {
    await repository.create(
      { userId: 'user-1', sessionId: 's-1', tokenHash: 'hash', expiresAt: at },
      tx,
    );

    expect(model.create).toHaveBeenCalledWith(
      { user_id: 'user-1', sessionId: 's-1', tokenHash: 'hash', expiresAt: at },
      { transaction: tx },
    );
  });

  it('locks the user row for the transaction', async () => {
    users.findOne.mockResolvedValue(null);

    await expect(repository.lockUser('user-1', tx)).resolves.toBeNull();

    expect(users.findOne.mock.calls[0][0]).toMatchObject({ transaction: tx, lock: 'UPDATE' });
  });

  it('revokes only the live tokens of a user', async () => {
    await repository.revokeUser('user-1', at, tx);

    expect(model.update).toHaveBeenCalledWith(
      { revokedAt: at },
      { where: { user_id: 'user-1', revokedAt: null }, transaction: tx },
    );
  });
});
