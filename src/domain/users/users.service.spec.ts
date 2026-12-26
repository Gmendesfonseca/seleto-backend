import { Test, TestingModule } from '@nestjs/testing';
import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { UniqueConstraintError } from 'sequelize';
import * as bcrypt from 'bcrypt';
import { ConfigService } from '@nestjs/config';
import { getConnectionToken } from '@nestjs/sequelize';
import { MailerService } from '@nestjs-modules/mailer';
import { UsersService } from './users.service';
import { UserRepositoryInterface } from './interfaces';
import { User } from './user.model';
import { SecretServiceInterface } from '../secret/interface/secret.service.interface';
import { SessionService } from '../auth/sessions/session.service';

describe('UsersService', () => {
  let service: UsersService;
  let repository: jest.Mocked<UserRepositoryInterface>;
  let configService: { get: jest.Mock };
  let mailerService: { sendMail: jest.Mock };
  let secretService: jest.Mocked<SecretServiceInterface>;
  let sessions: { revokeAll: jest.Mock };

  const tx = {};

  const mockUser = {
    id: '550e8400-e29b-41d4-a716-446655440000',
    name: 'John Doe',
    username: 'johndoe',
    email: 'john.doe@example.com',
    password: 'hashedPassword123',
    status: 'ACTIVE',
    type: 'PERSON',
  } as User;

  beforeEach(async () => {
    configService = { get: jest.fn() };
    mailerService = { sendMail: jest.fn() };
    sessions = { revokeAll: jest.fn() };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UsersService,
        {
          provide: UserRepositoryInterface,
          useValue: {
            findOne: jest.fn(),
            findAll: jest.fn(),
            create: jest.fn(),
            update: jest.fn(),
            delete: jest.fn(),
          },
        },
        { provide: ConfigService, useValue: configService },
        { provide: MailerService, useValue: mailerService },
        { provide: SessionService, useValue: sessions },
        {
          provide: getConnectionToken(),
          useValue: { transaction: (work: (t: unknown) => unknown) => work(tx) },
        },
        {
          provide: SecretServiceInterface,
          useValue: {
            generateSecret: jest.fn(),
            createSecret: jest.fn(),
            validateSecret: jest.fn(),
            consumeSecret: jest.fn(),
            createEmailChange: jest.fn().mockResolvedValue(true),
            consumeEmailChange: jest.fn(),
            revokeSecrets: jest.fn(),
          },
        },
      ],
    }).compile();

    service = module.get(UsersService);
    repository = module.get(UserRepositoryInterface);
    secretService = module.get(SecretServiceInterface);
  });

  describe('lookups', () => {
    it('findById queries the repository by id', async () => {
      repository.findOne.mockResolvedValue(mockUser);

      await expect(service.findById(mockUser.id)).resolves.toBe(mockUser);
      expect(repository.findOne).toHaveBeenCalledWith({ id: mockUser.id });
    });

    it('findById returns null for an unknown id', async () => {
      repository.findOne.mockResolvedValue(null);

      await expect(service.findById('missing')).resolves.toBeNull();
    });

    it('findByEmail queries the repository by email', async () => {
      repository.findOne.mockResolvedValue(mockUser);

      await expect(service.findByEmail(mockUser.email)).resolves.toBe(mockUser);
      expect(repository.findOne).toHaveBeenCalledWith({ email: mockUser.email });
    });

    it('findByCredentials queries by email and password together', async () => {
      repository.findOne.mockResolvedValue(mockUser);

      await service.findByCredentials({ email: mockUser.email, password: 'hashed' });

      expect(repository.findOne).toHaveBeenCalledWith({
        email: mockUser.email,
        password: 'hashed',
      });
    });

    it('findAll forwards the filters and returns users with total', async () => {
      const page = { users: [mockUser], total: 1 };
      repository.findAll.mockResolvedValue(page);

      await expect(service.findAll({ status: 'ACTIVE', page: 2, limit: 5 })).resolves.toBe(page);
      expect(repository.findAll).toHaveBeenCalledWith({ status: 'ACTIVE', page: 2, limit: 5 });
    });
  });

  describe('activate', () => {
    it('sets the user status to ACTIVE with a secret issued to that user', async () => {
      secretService.consumeSecret.mockResolvedValue(mockUser.id);

      await service.activate({ id: mockUser.id, secret: 's' });

      expect(secretService.consumeSecret).toHaveBeenCalledWith(
        { secret: 's', type: 'EMAIL', userId: mockUser.id },
        tx,
      );
      expect(repository.update).toHaveBeenCalledWith(mockUser.id, { status: 'ACTIVE' }, tx);
    });

    it('changes nothing when the secret is not valid', async () => {
      secretService.consumeSecret.mockResolvedValue(null);

      await expect(service.activate({ id: mockUser.id, secret: 's' })).rejects.toThrow(
        UnauthorizedException,
      );
      expect(repository.update).not.toHaveBeenCalled();
    });
  });

  describe('updateUsername', () => {
    it('updates the username of an existing user', async () => {
      repository.findOne.mockResolvedValue(mockUser);

      await service.updateUsername({ id: mockUser.id, username: 'newname' });

      expect(repository.update).toHaveBeenCalledWith(mockUser.id, { username: 'newname' });
    });

    it('throws NotFoundException and does not update when the user is missing', async () => {
      repository.findOne.mockResolvedValue(null);

      await expect(service.updateUsername({ id: 'missing', username: 'x' })).rejects.toThrow(
        NotFoundException,
      );
      expect(repository.update).not.toHaveBeenCalled();
    });
  });

  describe('updatePassword', () => {
    it('stores the hashed password', async () => {
      await service.updatePassword(mockUser.id, 'new-hash');

      expect(repository.update).toHaveBeenCalledWith(
        mockUser.id,
        { password: 'new-hash' },
        undefined,
      );
      expect(secretService.revokeSecrets).toHaveBeenCalledWith(mockUser.id, 'EMAIL', undefined);
    });
  });

  describe('update', () => {
    it('drops undefined fields before updating', async () => {
      const updated = { ...mockUser, username: 'renamed' } as User;
      repository.findOne.mockResolvedValue(mockUser);
      repository.update.mockResolvedValue(updated);

      const result = await service.update(mockUser.id, { username: 'renamed', email: undefined });

      expect(repository.update).toHaveBeenCalledWith(mockUser.id, { username: 'renamed' });
      expect(result).toBe(updated);
    });

    it('returns the user unchanged when there is nothing to update', async () => {
      repository.findOne.mockResolvedValue(mockUser);

      await expect(service.update(mockUser.id, { username: undefined })).resolves.toBe(mockUser);
      expect(repository.update).not.toHaveBeenCalled();
    });

    it('throws NotFoundException when the user is missing', async () => {
      repository.findOne.mockResolvedValue(null);

      await expect(service.update('missing', { username: 'x' })).rejects.toThrow(NotFoundException);
      expect(repository.update).not.toHaveBeenCalled();
    });
  });

  describe('requestEmailChange', () => {
    const request = { id: mockUser.id, email: 'new@example.com', password: 'test-password' };
    const account = async () =>
      ({ ...mockUser, password: await bcrypt.hash('test-password', 4) }) as User;

    beforeEach(() => {
      secretService.generateSecret.mockReturnValue('generated-secret');
      configService.get.mockReturnValue('https://front.test');
    });

    it('stores the address with the key and mails the link only to it', async () => {
      const user = await account();
      repository.findOne.mockResolvedValue(user);

      await service.requestEmailChange(request);

      expect(repository.findOne.mock.calls).toEqual([[{ id: mockUser.id }]]);
      expect(secretService.createEmailChange).toHaveBeenCalledWith({
        secret: 'generated-secret',
        userId: mockUser.id,
        email: 'new@example.com',
        passwordHash: user.password,
      });
      expect(mailerService.sendMail.mock.calls).toEqual([
        [
          {
            to: 'new@example.com',
            subject: 'Confirm your new email address',
            template: './change-email',
            context: { link: 'https://front.test/change-email/generated-secret' },
          },
        ],
        [
          {
            to: mockUser.email,
            subject: 'Email change requested',
            template: './email-change-requested',
            context: { link: 'https://front.test' },
          },
        ],
      ]);
    });

    it('does not fail when an email cannot be sent', async () => {
      repository.findOne.mockResolvedValue(await account());
      mailerService.sendMail.mockRejectedValue(new Error('SMTP down'));

      await expect(service.requestEmailChange(request)).resolves.toBeUndefined();
    });

    it('mails nothing when the password changed meanwhile', async () => {
      repository.findOne.mockResolvedValue(await account());
      secretService.createEmailChange.mockResolvedValueOnce(false);

      await expect(service.requestEmailChange(request)).rejects.toThrow(ForbiddenException);
      expect(mailerService.sendMail).not.toHaveBeenCalled();
    });

    it.each([['a wrong password'], ['an unknown user']])(
      'refuses %s without creating a key',
      async (reason) => {
        repository.findOne.mockResolvedValue(reason === 'an unknown user' ? null : await account());

        await expect(service.requestEmailChange({ ...request, password: 'wrong' })).rejects.toThrow(
          ForbiddenException,
        );
        expect(secretService.createEmailChange).not.toHaveBeenCalled();
        expect(mailerService.sendMail).not.toHaveBeenCalled();
      },
    );
  });

  describe('confirmEmailChange', () => {
    const change = {
      userId: mockUser.id,
      email: 'new@example.com',
      previousEmail: mockUser.email,
    };

    it('sets the stored address, ends the sessions and reset keys and tells the old one', async () => {
      secretService.consumeEmailChange.mockResolvedValue(change);
      configService.get.mockReturnValue('https://front.test');

      await service.confirmEmailChange('s');

      expect(secretService.consumeEmailChange).toHaveBeenCalledWith('s', tx);
      expect(repository.update).toHaveBeenCalledWith(mockUser.id, { email: 'new@example.com' }, tx);
      expect(secretService.revokeSecrets).toHaveBeenCalledWith(mockUser.id, 'PASSWORD', tx);
      expect(sessions.revokeAll).toHaveBeenCalledWith(mockUser.id, tx);
      expect(mailerService.sendMail).toHaveBeenCalledWith({
        to: mockUser.email,
        subject: 'Your email address changed',
        template: './email-changed',
        context: { link: 'https://front.test' },
      });
    });

    it('changes nothing when the key is not valid', async () => {
      secretService.consumeEmailChange.mockResolvedValue(null);

      await expect(service.confirmEmailChange('bad')).rejects.toThrow(UnauthorizedException);
      expect(repository.update).not.toHaveBeenCalled();
      expect(mailerService.sendMail).not.toHaveBeenCalled();
    });

    it.each([
      [new UniqueConstraintError({}), ConflictException],
      [new Error('connection lost'), Error],
    ])('fails without side effects when the update throws %s', async (failure, expected) => {
      secretService.consumeEmailChange.mockResolvedValue(change);
      repository.update.mockRejectedValue(failure);

      await expect(service.confirmEmailChange('s')).rejects.toThrow(expected);
      expect(sessions.revokeAll).not.toHaveBeenCalled();
      expect(mailerService.sendMail).not.toHaveBeenCalled();
    });
  });

  describe('create and delete', () => {
    it('create forwards the input to the repository', async () => {
      const input = {
        email: 'a@b.com',
        password: 'hash',
        username: 'ab',
        name: 'A B',
        type: 'PERSON',
      };
      repository.create.mockResolvedValue(mockUser);

      await expect(service.create(input)).resolves.toBe(mockUser);
      expect(repository.create).toHaveBeenCalledWith(input, undefined);
    });

    it('delete removes the user by id', async () => {
      await service.delete(mockUser.id);

      expect(repository.delete).toHaveBeenCalledWith(mockUser.id);
    });
  });
});
