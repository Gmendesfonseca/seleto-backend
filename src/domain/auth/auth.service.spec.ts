import { ConflictException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { MailerService } from '@nestjs-modules/mailer';
import * as bcrypt from 'bcrypt';
import { UniqueConstraintError } from 'sequelize';

import { AuthService } from './auth.service';
import { SignUpDto } from './interfaces';
import { UsersServiceInterface } from '../users/interfaces';
import { SecretServiceInterface } from '../secret/interface/secret.service.interface';
import { CompanyServiceInterface } from '../companies/interfaces/company.service.interface';
import { PersonServiceInterface } from '../persons/interfaces/person.service.interface';
import { PhoneServiceInterface, PhoneType } from '../phones';
import { UserType } from 'src/shared/utils/constants';

jest.mock('bcrypt');

describe('AuthService', () => {
  const usersService = {
    findByEmail: jest.fn(),
    findById: jest.fn(),
    create: jest.fn(),
    updatePassword: jest.fn(),
  };
  const secretService = {
    generateSecret: jest.fn(),
    validateSecret: jest.fn(),
    createSecret: jest.fn(),
    consumeSecret: jest.fn(),
  };
  const jwtService = { sign: jest.fn(), verify: jest.fn() };
  const mailerService = { sendMail: jest.fn() };
  const companyService = { findByUserId: jest.fn(), create: jest.fn() };
  const personService = { findByUserId: jest.fn(), create: jest.fn() };
  const phoneService = { create: jest.fn() };
  const tx = {};
  const sessions = { open: jest.fn(), rotate: jest.fn(), revoke: jest.fn() };
  const sequelize = { transaction: jest.fn() };

  let service: AuthService;

  const personUser = {
    id: 'user-1',
    email: 'jane@example.com',
    username: 'jane',
    password: 'hashed:test-password',
    type: UserType.PERSON,
    status: 'ACTIVE',
  };
  const companyUser = { ...personUser, id: 'user-2', type: UserType.COMPANY };
  const person = { id: 'person-1', cpf: '12345678901' };
  const company = { id: 'company-1', cnpj: '12345678000199' };

  const expectedConfig = {
    auth2f: false,
    default_interface: 'LIGHT',
    default_language: 'pt',
    default_timezone: 'UTC',
    master: false,
  };

  beforeEach(() => {
    jest.resetAllMocks();
    sequelize.transaction.mockImplementation((work: (t: unknown) => unknown) => work(tx));
    (bcrypt.hash as jest.Mock).mockImplementation(async (value: string) => `hashed:${value}`);
    (bcrypt.compare as jest.Mock).mockImplementation(
      async (value: string, hash: string) => hash === `hashed:${value}`,
    );
    jwtService.sign.mockImplementation(
      (_payload: unknown, options: { expiresIn: number }) => `token-${options.expiresIn}`,
    );
    sessions.open.mockResolvedValue(true);
    sessions.rotate.mockResolvedValue(true);

    service = new AuthService(
      jwtService as unknown as JwtService,
      usersService as unknown as UsersServiceInterface,
      secretService as unknown as SecretServiceInterface,
      mailerService as unknown as MailerService,
      companyService as unknown as CompanyServiceInterface,
      personService as unknown as PersonServiceInterface,
      phoneService as unknown as PhoneServiceInterface,
      sequelize as never,
      sessions as never,
      { get: () => 'https://front.test' } as never,
    );
  });

  describe('an address changed while the request was in flight', () => {
    beforeEach(() => {
      usersService.findByEmail.mockResolvedValueOnce(personUser).mockResolvedValueOnce(null);
      personService.findByUserId.mockResolvedValue(person);
    });

    it('hands out no session', async () => {
      await expect(service.signIn(personUser.email, 'test-password')).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('mails no reset key to the old address', async () => {
      await service.forgotPassword(personUser.email);

      expect(mailerService.sendMail).not.toHaveBeenCalled();
    });
  });

  describe('signIn', () => {
    it('signs a person session with the person profile in the token payload', async () => {
      usersService.findByEmail.mockResolvedValue(personUser);
      personService.findByUserId.mockResolvedValue(person);

      const result = await service.signIn('jane@example.com', 'test-password');

      expect(bcrypt.compare).toHaveBeenCalledWith('test-password', personUser.password);
      const expectedPayload = {
        sub: 'user-1',
        username: 'jane',
        companyId: null,
        profileId: 'person-1',
        profile: person,
        config: expectedConfig,
      };
      expect(jwtService.sign).toHaveBeenNthCalledWith(
        1,
        { ...expectedPayload, sid: expect.any(String), typ: 'access' },
        { expiresIn: 900 },
      );
      expect(jwtService.sign).toHaveBeenNthCalledWith(
        2,
        { ...expectedPayload, sid: expect.any(String), typ: 'refresh', jti: expect.any(String) },
        { expiresIn: 604800 },
      );
      expect(result).toEqual({
        accessToken: 'token-900',
        refreshToken: 'token-604800',
        expiresIn: 900,
        user: {
          id: 'user-1',
          username: 'jane',
          profileId: 'person-1',
          email: 'jane@example.com',
          type: 'PERSON',
          status: 'ACTIVE',
        },
      });
    });

    it('signs a company session scoped to the company id', async () => {
      usersService.findByEmail.mockResolvedValue(companyUser);
      companyService.findByUserId.mockResolvedValue(company);

      const result = await service.signIn('jane@example.com', 'test-password');

      expect(companyService.findByUserId).toHaveBeenCalledWith('user-2');
      expect(jwtService.sign).toHaveBeenCalledWith(
        expect.objectContaining({
          companyId: 'company-1',
          profileId: 'company-1',
          profile: company,
        }),
        { expiresIn: 900 },
      );
      expect(result.user.profileId).toBe('company-1');
    });

    it('defaults the status to ACTIVE when the user has none', async () => {
      usersService.findByEmail.mockResolvedValue({ ...personUser, status: undefined });
      personService.findByUserId.mockResolvedValue(person);

      const result = await service.signIn('jane@example.com', 'test-password');

      expect(result.user.status).toBe('ACTIVE');
    });

    it('rejects an unknown email without checking any password', async () => {
      usersService.findByEmail.mockResolvedValue(null);

      await expect(service.signIn('nobody@example.com', 'test-password')).rejects.toThrow(
        new UnauthorizedException('Invalid credentials'),
      );

      expect(bcrypt.compare).not.toHaveBeenCalled();
      expect(jwtService.sign).not.toHaveBeenCalled();
    });

    it('rejects a wrong password with the same error as an unknown email', async () => {
      usersService.findByEmail.mockResolvedValue(personUser);

      await expect(service.signIn('jane@example.com', 'wrong-password')).rejects.toThrow(
        new UnauthorizedException('Invalid credentials'),
      );

      expect(jwtService.sign).not.toHaveBeenCalled();
    });

    it('fails when a person user has no person profile', async () => {
      usersService.findByEmail.mockResolvedValue(personUser);
      personService.findByUserId.mockResolvedValue(null);

      await expect(service.signIn('jane@example.com', 'test-password')).rejects.toThrow(
        new NotFoundException('Person not found'),
      );
    });

    it('fails when a company user has no company profile', async () => {
      usersService.findByEmail.mockResolvedValue(companyUser);
      companyService.findByUserId.mockResolvedValue(null);

      await expect(service.signIn('jane@example.com', 'test-password')).rejects.toThrow(
        new NotFoundException('Company not found'),
      );
    });
  });

  describe('signUp', () => {
    const personInput: SignUpDto = {
      name: 'Jane Doe',
      username: 'jane',
      password: 'test-password',
      email: 'jane@example.com',
      type: UserType.PERSON,
      cpf: '12345678901',
      phone: '+5511999999999',
    };

    beforeEach(() => {
      usersService.findByEmail.mockResolvedValue(null);
      usersService.create.mockResolvedValue({ id: 'user-1' });
    });

    it('creates the user with a hashed password, the person profile, the phone and a welcome email', async () => {
      await service.signUp(personInput);

      expect(bcrypt.hash).toHaveBeenCalledWith('test-password', 12);
      expect(usersService.create).toHaveBeenCalledWith(
        {
          type: 'PERSON',
          name: 'Jane Doe',
          email: 'jane@example.com',
          username: 'jane',
          password: 'hashed:test-password',
        },
        tx,
      );
      expect(personService.create).toHaveBeenCalledWith(
        { cpf: '12345678901', userId: 'user-1' },
        tx,
      );
      expect(companyService.create).not.toHaveBeenCalled();
      expect(phoneService.create).toHaveBeenCalledWith(
        {
          number: '+5511999999999',
          userId: 'user-1',
          type: PhoneType.WORK,
          isPrimary: true,
        },
        tx,
      );
      expect(mailerService.sendMail).toHaveBeenCalledWith({
        to: 'jane@example.com',
        subject: 'Bem vindo ao Seleto!',
        template: 'welcome',
        context: { name: 'jane', link: 'https://front.test' },
      });
    });

    it('creates the company profile for company accounts', async () => {
      await service.signUp({
        ...personInput,
        type: UserType.COMPANY,
        cpf: undefined,
        cnpj: '12345678000199',
      });

      expect(companyService.create).toHaveBeenCalledWith(
        {
          cnpj: '12345678000199',
          userId: 'user-1',
        },
        tx,
      );
      expect(personService.create).not.toHaveBeenCalled();
    });

    it('does not create a phone when none is provided', async () => {
      await service.signUp({ ...personInput, phone: '' });

      expect(phoneService.create).not.toHaveBeenCalled();
    });

    it('rejects an email that is already registered and creates nothing', async () => {
      usersService.findByEmail.mockResolvedValue(personUser);

      await expect(service.signUp(personInput)).rejects.toThrow(
        new ConflictException('User already exists'),
      );

      expect(usersService.create).not.toHaveBeenCalled();
      expect(personService.create).not.toHaveBeenCalled();
    });

    it('answers a unique index violation with a conflict', async () => {
      personService.create.mockRejectedValue(new UniqueConstraintError({}));

      await expect(service.signUp(personInput)).rejects.toThrow(
        new ConflictException('User already exists'),
      );

      expect(mailerService.sendMail).not.toHaveBeenCalled();
    });

    it('still succeeds when the welcome email cannot be sent', async () => {
      mailerService.sendMail.mockRejectedValue(new Error('smtp down'));

      await expect(service.signUp(personInput)).resolves.toBeUndefined();

      expect(personService.create).toHaveBeenCalled();
    });

    it('fails the transaction, and sends no email, when the profile cannot be created', async () => {
      let outcome: Promise<unknown> | undefined;
      sequelize.transaction.mockImplementation((work: (t: unknown) => Promise<unknown>) => {
        outcome = work(tx);
        return outcome;
      });
      personService.create.mockRejectedValue(new Error('duplicate cpf'));

      await expect(service.signUp(personInput)).rejects.toThrow('duplicate cpf');

      await expect(outcome).rejects.toThrow('duplicate cpf');
      expect(mailerService.sendMail).not.toHaveBeenCalled();
    });
  });

  describe('forgotPassword', () => {
    it('stores a password secret for the user and emails it', async () => {
      usersService.findByEmail.mockResolvedValue(personUser);
      secretService.generateSecret.mockReturnValue('generated-secret');

      await service.forgotPassword('jane@example.com');

      expect(secretService.createSecret).toHaveBeenCalledWith({
        secret: 'generated-secret',
        type: 'PASSWORD',
        userId: 'user-1',
      });
      expect(mailerService.sendMail).toHaveBeenCalledWith({
        to: 'jane@example.com',
        subject: 'Solicitação de Redefinição de Senha',
        template: 'password-reset',
        context: { link: 'https://front.test/reset-password/generated-secret' },
      });
    });

    it('answers for an unknown email as for a known one, without a secret or an email', async () => {
      usersService.findByEmail.mockResolvedValue(null);

      await expect(service.forgotPassword('nobody@example.com')).resolves.toBeUndefined();

      expect(secretService.createSecret).not.toHaveBeenCalled();
      expect(mailerService.sendMail).not.toHaveBeenCalled();
    });

    it('still succeeds when the reset email cannot be sent', async () => {
      usersService.findByEmail.mockResolvedValue(personUser);
      mailerService.sendMail.mockRejectedValue(new Error('smtp down'));

      await expect(service.forgotPassword('jane@example.com')).resolves.toBeUndefined();
    });
  });

  describe('checkSecretKey', () => {
    it('validates the key as a PASSWORD secret', async () => {
      secretService.validateSecret.mockResolvedValue(true);

      await expect(service.checkSecretKey('secret-123')).resolves.toBe(true);

      expect(secretService.validateSecret).toHaveBeenCalledWith({
        secret: 'secret-123',
        type: 'PASSWORD',
      });
    });

    it('rejects an invalid key', async () => {
      secretService.validateSecret.mockResolvedValue(false);

      await expect(service.checkSecretKey('bad')).rejects.toThrow(
        new UnauthorizedException('Invalid secret key'),
      );
    });
  });

  describe('resetPassword', () => {
    it('consumes the secret and stores the hashed password in one transaction', async () => {
      secretService.validateSecret.mockResolvedValue(true);
      secretService.consumeSecret.mockResolvedValue('user-1');

      await service.resetPassword('secret-123', 'new-test-password');

      expect(secretService.consumeSecret).toHaveBeenCalledWith(
        { secret: 'secret-123', type: 'PASSWORD' },
        tx,
      );
      expect(usersService.updatePassword).toHaveBeenCalledWith(
        'user-1',
        'hashed:new-test-password',
        tx,
      );
    });

    it('changes nothing when another request spent the key first', async () => {
      secretService.validateSecret.mockResolvedValue(true);
      secretService.consumeSecret.mockResolvedValue(null);

      await expect(service.resetPassword('secret-123', 'new-test-password')).rejects.toThrow(
        new UnauthorizedException('Invalid secret key'),
      );

      expect(usersService.updatePassword).not.toHaveBeenCalled();
    });

    it('rejects an invalid key without touching the password', async () => {
      secretService.validateSecret.mockResolvedValue(false);

      await expect(service.resetPassword('bad', 'new-test-password')).rejects.toThrow(
        new UnauthorizedException('Invalid secret key'),
      );

      expect(bcrypt.hash).not.toHaveBeenCalled();
      expect(usersService.updatePassword).not.toHaveBeenCalled();
      expect(secretService.consumeSecret).not.toHaveBeenCalled();
    });
  });

  describe('refreshToken', () => {
    it('issues a new session for the user in the refresh token', async () => {
      jwtService.verify.mockReturnValue({ sub: 'user-1', typ: 'refresh', sid: 's-1' });
      usersService.findById.mockResolvedValue(personUser);
      personService.findByUserId.mockResolvedValue(person);

      const result = await service.refreshToken('old-refresh-token');

      expect(jwtService.verify).toHaveBeenCalledWith('old-refresh-token');
      expect(usersService.findById).toHaveBeenCalledWith('user-1');
      expect(jwtService.sign).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          sub: 'user-1',
          typ: 'access',
          profileId: 'person-1',
          companyId: null,
        }),
        { expiresIn: 900 },
      );
      expect(jwtService.sign).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ typ: 'refresh' }),
        { expiresIn: 604800 },
      );
      expect(result).toEqual({
        accessToken: 'token-900',
        refreshToken: 'token-604800',
        expiresIn: 900,
        user: {
          id: 'user-1',
          username: 'jane',
          profileId: 'person-1',
          email: 'jane@example.com',
          type: 'PERSON',
          status: 'ACTIVE',
        },
      });
    });

    it.each([['access'], [undefined]])('rejects a token whose type is %s', async (typ) => {
      jwtService.verify.mockReturnValue({ sub: 'user-1', typ, sid: 's-1' });

      await expect(service.refreshToken('wrong-type')).rejects.toThrow(
        new UnauthorizedException('Invalid refresh token'),
      );

      expect(usersService.findById).not.toHaveBeenCalled();
      expect(jwtService.sign).not.toHaveBeenCalled();
    });

    it('rejects a token without a session, or one its session refuses', async () => {
      jwtService.verify.mockReturnValueOnce({ sub: 'user-1', typ: 'refresh' });
      await expect(service.refreshToken('no-session')).rejects.toThrow(UnauthorizedException);

      jwtService.verify.mockReturnValue({ sub: 'user-1', typ: 'refresh', sid: 's-1' });
      usersService.findById.mockResolvedValue(personUser);
      personService.findByUserId.mockResolvedValue(person);
      sessions.rotate.mockResolvedValue(false);

      await expect(service.refreshToken('replayed')).rejects.toThrow(
        new UnauthorizedException('Invalid refresh token'),
      );
    });

    it('rejects a token that fails verification', async () => {
      jwtService.verify.mockImplementation(() => {
        throw new Error('jwt expired');
      });

      await expect(service.refreshToken('expired')).rejects.toThrow(
        new UnauthorizedException('Invalid refresh token'),
      );

      expect(usersService.findById).not.toHaveBeenCalled();
    });

    it('rejects a token whose user no longer exists', async () => {
      jwtService.verify.mockReturnValue({ sub: 'ghost', typ: 'refresh', sid: 's-1' });
      usersService.findById.mockResolvedValue(null);

      await expect(service.refreshToken('orphan')).rejects.toThrow(
        new UnauthorizedException('Invalid refresh token'),
      );

      expect(jwtService.sign).not.toHaveBeenCalled();
    });

    it('reports a missing profile as an invalid refresh token', async () => {
      jwtService.verify.mockReturnValue({ sub: 'user-2', typ: 'refresh', sid: 's-1' });
      usersService.findById.mockResolvedValue(companyUser);
      companyService.findByUserId.mockResolvedValue(null);

      await expect(service.refreshToken('token')).rejects.toThrow(
        new UnauthorizedException('Invalid refresh token'),
      );
    });
  });

  describe('logout', () => {
    it('revokes the session named by the access token', async () => {
      await service.logout('user-1', 's-1');

      expect(sessions.revoke).toHaveBeenCalledWith('user-1', 's-1');
    });

    it('has nothing to revoke for a token without a session', async () => {
      await service.logout('user-1');

      expect(sessions.revoke).not.toHaveBeenCalled();
    });
  });
});
