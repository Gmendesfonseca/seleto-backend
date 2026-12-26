import { createHash } from 'node:crypto';
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/sequelize';
import { SecretService } from './secret.service';
import { Secret } from './secret.model';

describe('SecretService', () => {
  let service: SecretService;

  const secretModel = {
    findOne: jest.fn(),
    create: jest.fn(),
    destroy: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [SecretService, { provide: getModelToken(Secret), useValue: secretModel }],
    }).compile();

    service = module.get(SecretService);
  });

  afterEach(() => jest.restoreAllMocks());

  describe('generateSecret', () => {
    it('returns a different url-safe value on every call', () => {
      const values = new Set(Array.from({ length: 50 }, () => service.generateSecret()));

      expect(values.size).toBe(50);
      values.forEach((value) => expect(value).toMatch(/^[a-z0-9]{20,}$/));
    });

    it('does not rely on Math.random', () => {
      const random = jest.spyOn(Math, 'random');

      service.generateSecret();

      expect(random).not.toHaveBeenCalled();
    });
  });

  const hash = (value: string) => createHash('sha256').update(value).digest('hex');

  describe('validateSecret', () => {
    it('looks the secret up by hash and type, ignoring expired ones', async () => {
      secretModel.findOne.mockResolvedValue({ id: 's-1' });

      await expect(service.validateSecret({ secret: 'abc', type: 'PASSWORD' })).resolves.toBe(true);

      const { where } = secretModel.findOne.mock.calls[0][0];
      expect(where).toMatchObject({ secret: hash('abc'), type: 'PASSWORD' });
      expect(Object.getOwnPropertySymbols(where.expiresAt)).toHaveLength(1);
    });

    it('returns false when no secret of that type exists', async () => {
      secretModel.findOne.mockResolvedValue(null);

      await expect(service.validateSecret({ secret: 'abc', type: 'EMAIL' })).resolves.toBe(false);
    });
  });

  describe('createSecret', () => {
    it('persists only the hash, with its type, owner and expiry', async () => {
      await service.createSecret({ secret: 'abc', type: 'PASSWORD', userId: 'user-1' });

      expect(secretModel.create).toHaveBeenCalledWith({
        secret: hash('abc'),
        type: 'PASSWORD',
        userId: 'user-1',
        expiresAt: expect.any(Date),
      });
    });
  });

  describe('consumeSecret', () => {
    it('returns the owner only to the caller whose delete removed the row', async () => {
      secretModel.findOne.mockResolvedValue({ id: 's-1', userId: 'user-1' });
      secretModel.destroy.mockResolvedValueOnce(1).mockResolvedValueOnce(0);
      const input = { secret: 'abc', type: 'PASSWORD' as const };

      await expect(service.consumeSecret(input)).resolves.toBe('user-1');
      await expect(service.consumeSecret(input)).resolves.toBeNull();
    });

    it('returns null when the secret is unknown', async () => {
      secretModel.findOne.mockResolvedValue(null);

      await expect(service.consumeSecret({ secret: 'abc', type: 'EMAIL' })).resolves.toBeNull();
      expect(secretModel.destroy).not.toHaveBeenCalled();
    });
  });
});
